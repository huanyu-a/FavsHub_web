"""Real-request verification: the publish admission gate (2026-12-22).

The legacy probe ladder (07 §8.3) is a *credential liveness* check built around
``GET {base}/models``.  A relay's SPA front page frequently answers that path
with ``200 text/html``; the old rule "2xx -> valid" then published a card whose
"API 地址" was not an API at all (``https://free.hiyo.top/url``,
``https://api.kunyou.asia/v1API`` ...).  The site owner's requirement is
stricter: **only a key that passes a real generation request may be published**;
keys that fail must be diagnosed for the interface/base-URL problem and kept
off the page.

This module owns that check.  It is intentionally separate from
:mod:`probe.prober`: the existing ladder remains the cheap first pass and its
contract tests stay untouched, while this stage sends the smallest possible
real request (``max_tokens=16``, "Reply with exactly one word: pong") over:

* ``POST {base}/chat/completions`` (classic OpenAI-compatible relays), or
* ``POST {base}/responses`` with ``stream: true`` (relays that only expose the
  Responses API - e.g. openminds.one, verified 2026-12-21).

A 200 HTML page, a 200 JSON notice template (free.hiyo.top's
``chatcmpl-freeblock000`` "仅限 Coding 客户端" message), or any JSON/SSE body
that does not contain the answered word ``pong`` is a failure.  This semantic
check is deliberate: it rejects SPA fallbacks and canned notices that HTTP
status / JSON shape checks would accept.

On failure the verifier tries a small set of plausible, non-invented base-URL
candidates (same host, only root <-> ``/v1``, and the ``/url`` key-label typo
seen on free.hiyo.top).  A candidate that passes is returned as
``VerifyResult.base_url`` so the cycle can repair the row instead of guessing.
No key material is written into the result / attempts / detail strings; the
plaintext key is only placed in the Authorization header of the request.
"""
from __future__ import annotations

import base64
import json
import uuid
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from interfaces import CredentialPair

#: Ask for a deterministic answer so a canned notice / error page cannot pass.
VERIFY_PROMPT = "Reply with exactly one word: pong"
EXPECTED_WORD = "pong"
CHAT_MAX_TOKENS = 16
RESPONSES_MAX_OUTPUT_TOKENS = 32

#: Per base URL: try at most this many models (first two model ids, then models
#: mentioned by the post, then a tiny generic fallback only when nothing is known).
MAX_MODEL_CANDIDATES = 2
#: Image responses may include a ~400 KB base64 PNG.  Keep the cap bounded.
MAX_BODY_BYTES = 2_000_000
DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0 Safari/537.36"
)
#: Used only when neither ``GET /models`` nor the post names a model.  A false
#: positive still has to answer ``pong``; a real provider that accepts one of
#: these names can therefore be admitted without inventing an endpoint.
FALLBACK_MODELS: Tuple[str, ...] = ("gpt-4o-mini", "gpt-3.5-turbo", "deepseek-chat")

#: (method, url, headers, body) -> (status, content_type, body_text)
Transport = Callable[[str, str, Dict[str, str], Optional[bytes]], Tuple[int, str, str]]


@dataclass(frozen=True)
class VerifyResult:
    """Outcome of one real generation request attempt set.  Never holds a key."""

    ok: bool
    base_url: str = ""
    protocol: str = ""       # chat_completions | responses
    model: str = ""
    http_status: int = 0
    error_code: str = ""
    detail: str = ""
    models: Tuple[str, ...] = ()
    attempts: Tuple[str, ...] = field(default_factory=tuple)


def candidate_bases(base_url: str) -> List[str]:
    """Small, conservative list of base URLs for one stored value.

    The original value is always first.  Corrections only stay on the same
    host and only use the two observed interface mistakes:

    * a bare host that serves the API under ``/v1`` (``https://host`` ->
      ``https://host/v1``);
    * the ``/url`` label glued onto a host (``https://host/url`` -> the origin
      and its ``/v1``), and the supported "URL 即 key" form
      (``https://host/sk-...`` -> try the origin / ``/v1`` as a fallback).

    Nothing is invented beyond those shapes, and the caller only adopts a
    candidate after a real ``pong`` answer proves it works.
    """
    raw = (base_url or "").strip()
    if not raw:
        return []
    if "://" not in raw:
        raw = "https://" + raw
    parts = urllib.parse.urlsplit(raw)
    if not parts.netloc or any(ch.isspace() for ch in parts.netloc):
        return []
    scheme = (parts.scheme or "https").lower()
    path = parts.path.rstrip("/")
    base = urllib.parse.urlunsplit((scheme, parts.netloc, path, "", ""))
    origin = urllib.parse.urlunsplit((scheme, parts.netloc, "", "", ""))
    out: List[str] = []

    def add(value: str) -> None:
        value = value.rstrip("/")
        if value and value not in out:
            out.append(value)

    add(base)
    if not path:
        add(origin + "/v1")
    else:
        low = path.lower()
        if low == "/url":
            add(origin)
            add(origin + "/v1")
        elif "/sk-" in low:
            add(origin)
            add(origin + "/v1")
        elif not low.endswith("/v1"):
            add(base + "/v1")
    return out


def _looks_chat_model(model_id: str) -> bool:
    """Skip obvious non-chat model ids (embeddings, images, audio, ...)."""
    low = model_id.lower()
    return not any(marker in low for marker in (
        "embed", "whisper", "tts", "dall", "moderation", "rerank",
        "transcribe", "audio", "image-", "-image", "stable-diffusion",
    ))


def _strip_markdown(text: str) -> str:
    return text.strip().strip("`").strip().strip('"').strip("'").strip()


def _chat_content(choice: Any) -> str:
    """Best-effort assistant text from one chat ``choice``."""
    if not isinstance(choice, dict):
        return ""
    message = choice.get("message")
    if not isinstance(message, dict):
        return ""
    pieces: List[str] = []
    for key in ("content", "reasoning_content", "reasoning"):
        value = message.get(key)
        if isinstance(value, str):
            pieces.append(value)
        elif isinstance(value, list):
            for part in value:
                if isinstance(part, str):
                    pieces.append(part)
                elif isinstance(part, dict):
                    text = part.get("text") or part.get("content")
                    if isinstance(text, str):
                        pieces.append(text)
    return "\n".join(pieces)


def _responses_output_text(response: Any) -> str:
    """Collect text from a Responses API ``response`` object."""
    if not isinstance(response, dict):
        return ""
    pieces: List[str] = []
    if isinstance(response.get("output_text"), str):
        pieces.append(response["output_text"])
    output = response.get("output")
    if isinstance(output, list):
        for item in output:
            if not isinstance(item, dict):
                continue
            content = item.get("content")
            if isinstance(content, list):
                for part in content:
                    if isinstance(part, dict) and isinstance(part.get("text"), str):
                        pieces.append(part["text"])
    return "\n".join(pieces)


def _responses_sse(text: str) -> Tuple[bool, bool, str, str]:
    """Parse a Responses SSE body.

    Returns ``(completed, failed, output_text, error_detail)``.  Only event
    ``response.completed`` marks a finished generation; a ``response.created``
    alone is not enough (the old manual probe accepted that).
    """
    completed = False
    failed = False
    pieces: List[str] = []
    error_detail = ""
    for line in (text or "").splitlines():
        stripped = line.strip()
        if not stripped.startswith("data:"):
            continue
        data = stripped[5:].strip()
        if not data or data == "[DONE]":
            continue
        try:
            event = json.loads(data)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        kind = str(event.get("type") or "")
        if kind == "response.output_text.delta":
            delta = event.get("delta")
            if isinstance(delta, str):
                pieces.append(delta)
        elif kind == "response.output_text.done":
            done_text = event.get("text")
            if isinstance(done_text, str):
                pieces.append(done_text)
        elif kind == "response.completed":
            completed = True
            response = event.get("response")
            if not pieces:
                pieces.append(_responses_output_text(response))
        elif kind in ("response.failed", "response.error", "error"):
            failed = True
            err = event.get("error") or event.get("response") or {}
            if isinstance(err, dict):
                err = err.get("error") if isinstance(err.get("error"), dict) else err
                error_detail = str(err.get("message") or err.get("code") or err)[:200]
            else:
                error_detail = str(err)[:200]
    return completed, failed, "".join(pieces), error_detail


class RealRequestVerifier:
    """Verify one credential with a minimal generation request.

    ``transport`` is injectable for tests; the default performs stdlib HTTP so
    the crawler keeps its "only cryptography beyond stdlib" dependency rule.
    """

    def __init__(self, cfg: Any = None, transport: Optional[Transport] = None,
                 timeout: float = 30.0) -> None:
        self.cfg = cfg
        self.timeout = float(timeout)
        self.ua = str(getattr(cfg, "ua", "") or DEFAULT_UA)
        self.transport: Transport = transport or self._http_transport

    # ------------------------------------------------------------------
    # HTTP plumbing
    # ------------------------------------------------------------------
    def _http_transport(self, method: str, url: str, headers: Dict[str, str],
                        body: Optional[bytes]) -> Tuple[int, str, str]:
        request = urllib.request.Request(url, data=body, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read(MAX_BODY_BYTES)
                return (int(getattr(response, "status", 0) or response.getcode()),
                        str(response.headers.get("Content-Type", "")),
                        raw.decode("utf-8", "replace"))
        except urllib.error.HTTPError as exc:
            try:
                raw = exc.read(MAX_BODY_BYTES)
            except Exception:
                raw = b""
            ctype = ""
            try:
                ctype = str((exc.headers or {}).get("Content-Type", ""))
            except Exception:
                pass
            return int(exc.code), ctype, raw.decode("utf-8", "replace")
        except Exception as exc:  # transport errors never raise from the verifier
            return 0, "", f"{type(exc).__name__}: {exc}"

    def _headers(self, key: str, accept: str, url: str = "") -> Dict[str, str]:
        headers = {
            "Authorization": "Bearer " + key,
            "User-Agent": self.ua,
            "Accept": accept,
            "Content-Type": "application/json",
        }
        # OpenCode Go requires a per-conversation session header in addition
        # to its oc_ service-account key; without it every inference request is
        # rejected with 400 MissingSessionID even though /models returns 200.
        # A random local session id is enough for this one-shot verification.
        try:
            host = (urllib.parse.urlsplit(url).hostname or "").lower()
        except ValueError:
            host = ""
        if host == "opencode.ai" or host.endswith(".opencode.ai"):
            headers["x-opencode-session"] = "ses_" + uuid.uuid4().hex
        return headers

    @staticmethod
    def _clean_detail(text: str, key: str, limit: int = 180) -> str:
        value = str(text or "")
        if key:
            value = value.replace(key, "<redacted>")
        return value.replace("\n", " ").replace("\r", " ").strip()[:limit]

    def _model_ids(self, base: str, key: str) -> Tuple[List[str], Optional[Tuple[int, str, str]]]:
        """GET {base}/models; ``(ids, fatal_failure)``.

        A transport failure is returned as fatal so the caller does not spend
        more timeouts against the same dead host.  An HTTP 401/404/HTML answer is
        not fatal - chat/responses may still work and are tried with the post's
        model names.
        """
        status, ctype, text = self.transport(
            "GET", base + "/models",
            self._headers(key, "application/json", base + "/models"), None
        )
        if status == 0:
            return [], (status, ctype, text)
        if not (200 <= status < 300):
            return [], None
        if "html" in ctype.lower() or text.lstrip().startswith("<"):
            return [], None
        try:
            payload = json.loads(text)
        except ValueError:
            return [], None
        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, list):
            return [], None
        ids = [str(item.get("id")) for item in data
               if isinstance(item, dict) and item.get("id")]
        return ids, None

    def _models_for(self, ids: Sequence[str], pair: CredentialPair) -> List[str]:
        out: List[str] = []
        for model_id in list(ids) + list(getattr(pair, "models", ()) or ()):
            model_id = str(model_id or "").strip()
            if model_id and model_id not in out and _looks_chat_model(model_id):
                out.append(model_id)
        if not out:
            out = list(FALLBACK_MODELS)
        return out[:MAX_MODEL_CANDIDATES]

    @staticmethod
    def _looks_image_model(model_id: str) -> bool:
        low = model_id.lower()
        return any(marker in low for marker in (
            "gpt-image", "image-", "-image", "dall-e", "dall_", "flux",
            "seedream", "stable-diffusion", "imagen", "midjourney",
            "nano-banana", "seedance", "kling", "veo",
        ))

    def _image_models_for(self, ids: Sequence[str], pair: CredentialPair) -> List[str]:
        out: List[str] = []
        for model_id in list(ids) + list(getattr(pair, "models", ()) or ()):
            model_id = str(model_id or "").strip()
            if model_id and model_id not in out and self._looks_image_model(model_id):
                out.append(model_id)
        return out[:MAX_MODEL_CANDIDATES]

    @staticmethod
    def _failure_code(status: int, ctype: str, text: str) -> str:
        low = (text or "").lower()
        if status == 0:
            return "network_error"
        if status == 401:
            return "invalid_key"
        if status == 403:
            if any(word in low for word in (
                "insufficient", "quota", "balance", "credit", "余额", "额度", "配额",
            )):
                return "quota"
            return "forbidden"
        if status == 429:
            return "rate_limited"
        if status in (404, 405):
            return "endpoint_not_found"
        if "html" in (ctype or "").lower() or "<!doctype html" in low or "<html" in low:
            return "html_response"
        if status == 400:
            if "model" in low and any(word in low for word in (
                "not found", "does not exist", "doesn't exist", "not exist", "invalid model",
            )):
                return "model_not_found"
            return "bad_request"
        return "http_%d" % status

    def _failure(self, status: int, ctype: str, text: str, key: str) -> Tuple[int, str, str]:
        code = self._failure_code(status, ctype, text)
        detail = self._clean_detail(text, key)
        return status, code, detail

    # ------------------------------------------------------------------
    # One chat / one responses request
    # ------------------------------------------------------------------
    def _try_chat(self, base: str, key: str, model: str) -> Tuple[bool, int, str, str]:
        body = json.dumps({
            "model": model,
            "messages": [{"role": "user", "content": VERIFY_PROMPT}],
            "max_tokens": CHAT_MAX_TOKENS,
            "stream": False,
        }, ensure_ascii=False).encode("utf-8")
        status, ctype, text = self.transport(
            "POST", base + "/chat/completions",
            self._headers(key, "application/json", base + "/chat/completions"), body,
        )
        if not (200 <= status < 300):
            s, code, detail = self._failure(status, ctype, text, key)
            return False, s, code, detail
        if "html" in ctype.lower() or text.lstrip().startswith("<"):
            return False, status, "html_response", "200 HTML instead of JSON"
        try:
            payload = json.loads(text)
        except ValueError:
            return False, status, "invalid_response", self._clean_detail(text, key)
        if not isinstance(payload, dict):
            return False, status, "invalid_response", "JSON root is not an object"
        if payload.get("error"):
            err = payload.get("error")
            if isinstance(err, dict):
                err = err.get("message") or err.get("code") or err
            return False, status, "api_error", self._clean_detail(str(err), key)
        choices = payload.get("choices")
        if not isinstance(choices, list) or not choices:
            return False, status, "invalid_response", "JSON has no non-empty choices"
        content = "\n".join(_chat_content(c) for c in choices)
        if EXPECTED_WORD in content.lower():
            return True, status, "", ""
        # 200 JSON is not enough: free.hiyo.top returns a notice template with
        # model="notice" / id="chatcmpl-freeblock000" and a Chinese "仅限..."
        # message.  Only a generated answer matching the prompt is proof.
        cleaned = _strip_markdown(content)
        return False, status, "unexpected_reply", self._clean_detail(
            "no %r in reply: %r" % (EXPECTED_WORD, cleaned), key
        )

    def _try_responses(self, base: str, key: str, model: str) -> Tuple[bool, int, str, str]:
        body = json.dumps({
            "model": model,
            "input": VERIFY_PROMPT,
            "stream": True,
            "max_output_tokens": RESPONSES_MAX_OUTPUT_TOKENS,
        }, ensure_ascii=False).encode("utf-8")
        status, ctype, text = self.transport(
            "POST", base + "/responses",
            self._headers(key, "text/event-stream", base + "/responses"), body,
        )
        if not (200 <= status < 300):
            s, code, detail = self._failure(status, ctype, text, key)
            return False, s, code, detail
        low_ct = ctype.lower()
        if "html" in low_ct or text.lstrip().startswith("<"):
            return False, status, "html_response", "200 HTML instead of Responses API"
        if "data:" in text or "event:" in text:
            completed, failed, output_text, err = _responses_sse(text)
            if failed:
                return False, status, "api_error", self._clean_detail(err, key)
            if not completed:
                return False, status, "incomplete_stream", "SSE ended before response.completed"
            if EXPECTED_WORD in output_text.lower():
                return True, status, "", ""
            return False, status, "unexpected_reply", self._clean_detail(
                "no %r in response output: %r" % (EXPECTED_WORD, output_text[:120]), key
            )
        try:
            payload = json.loads(text)
        except ValueError:
            return False, status, "invalid_response", self._clean_detail(text, key)
        if not isinstance(payload, dict):
            return False, status, "invalid_response", "JSON root is not an object"
        if payload.get("status") not in ("completed", "succeeded"):
            if payload.get("error"):
                return False, status, "api_error", self._clean_detail(str(payload["error"]), key)
            return False, status, "invalid_response", "Responses status is not completed"
        output_text = _responses_output_text(payload)
        if EXPECTED_WORD in output_text.lower():
            return True, status, "", ""
        return False, status, "unexpected_reply", self._clean_detail(
            "no %r in response output: %r" % (EXPECTED_WORD, output_text[:120]), key
        )

    def _try_images(self, base: str, key: str, model: str) -> Tuple[bool, int, str, str]:
        """Verify an image-only relay with one minimal OpenAI Images request.

        PixelGate (nel.de5.net) and similar relays expose only
        ``POST /v1/images/generations``; chat/completions answers
        model_not_found even for a valid key.  A real image payload (base64
        image with a valid PNG/JPEG/GIF/WebP magic, or an http(s) URL) is the
        only accepted proof.  The generated image is never stored or logged.
        """
        body = json.dumps({
            "model": model,
            "prompt": "A tiny solid red circle centered on a white background. Minimal, simple.",
            "n": 1,
            "size": "1024x1024",
        }, ensure_ascii=False).encode("utf-8")
        url = base + "/images/generations"
        status, ctype, text = self.transport(
            "POST", url, self._headers(key, "application/json", url), body,
        )
        if not (200 <= status < 300):
            s, code, detail = self._failure(status, ctype, text, key)
            return False, s, code, detail
        if "html" in ctype.lower() or text.lstrip().startswith("<"):
            return False, status, "html_response", "200 HTML instead of image API"
        try:
            payload = json.loads(text)
        except ValueError:
            return False, status, "invalid_image_response", self._clean_detail(text, key)
        if not isinstance(payload, dict):
            return False, status, "invalid_image_response", "JSON root is not an object"
        if payload.get("error"):
            err = payload.get("error")
            if isinstance(err, dict):
                err = err.get("message") or err.get("code") or err
            return False, status, "api_error", self._clean_detail(str(err), key)
        data = payload.get("data")
        if not isinstance(data, list) or not data or not isinstance(data[0], dict):
            return False, status, "invalid_image_response", "JSON has no image data"
        first = data[0]
        b64_data = first.get("b64_json")
        if isinstance(b64_data, str) and len(b64_data) >= 1000:
            try:
                raw = base64.b64decode(b64_data, validate=False)
                if (raw.startswith(b"\x89PNG\r\n\x1a\n") or raw.startswith(b"\xff\xd8\xff")
                        or raw.startswith(b"GIF8")
                        or (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP")):
                    return True, status, "", ""
            except Exception:
                pass
        image_url = first.get("url")
        if isinstance(image_url, str) and image_url.startswith(("http://", "https://")):
            return True, status, "", ""
        return False, status, "invalid_image_response", "image payload has no valid b64/url"

    # ------------------------------------------------------------------
    # Public entry point
    # ------------------------------------------------------------------
    def verify(self, pair: CredentialPair) -> VerifyResult:
        key = str(getattr(pair, "key", "") or "")
        original = str(getattr(pair, "base_url", "") or "").strip()
        bases = candidate_bases(original)
        if not key or not bases:
            return VerifyResult(False, error_code="bad_input",
                                detail="missing key or base_url")

        attempts: List[str] = []
        last_status, last_code, last_detail = 0, "not_verified", ""
        all_ids: List[str] = []
        last_base = bases[0]

        for base in bases:
            last_base = base
            ids, fatal = self._model_ids(base, key)
            if ids:
                for model_id in ids:
                    if model_id not in all_ids:
                        all_ids.append(model_id)
            if fatal is not None:
                last_status, last_code, last_detail = self._failure(*fatal, key)
                attempts.append("models %s: %s %s" % (base, last_status, last_code))
                break  # transport failure is host-wide; no point trying /v1

            models = self._models_for(ids, pair)
            base_skip_reasons = {
                "invalid_key", "quota", "forbidden", "rate_limited", "network_error",
                "html_response",
            }
            skip_responses = False
            image_blocked = False
            for model in models:
                ok, status, code, detail = self._try_chat(base, key, model)
                attempts.append("chat %s [%s]: %s %s" % (base, model, status, code or "ok"))
                if ok:
                    return VerifyResult(
                        True, base_url=base, protocol="chat_completions", model=model,
                        http_status=status, models=tuple(all_ids), attempts=tuple(attempts),
                    )
                last_status, last_code, last_detail = status, code, detail
                if code == "unexpected_reply":
                    # Real answer but not the requested word (canned notice).
                    # Another model / the Responses endpoint on this host will
                    # not change the notice; move to the next base candidate.
                    skip_responses = True
                    break
                if code in base_skip_reasons:
                    skip_responses = True
                    image_blocked = True
                    break
                if code == "endpoint_not_found":
                    # The relay may expose only the Responses API (openminds).
                    # Do not spend more chat models, but do try /responses.
                    break
                # model_not_found / bad_request / invalid_response: try next model
            if skip_responses and image_blocked:
                # An auth/quota/HTML answer won't become a success for another
                # model or for /responses on this same base.  Move on.
                continue

            # Chat completions is the canonical check; only after it failed in a
            # way that could mean "this relay is Responses-only" do we pay for
            # one Responses attempt per model.
            if not skip_responses:
                for model in models[:1]:
                    ok, status, code, detail = self._try_responses(base, key, model)
                    attempts.append("responses %s [%s]: %s %s" % (base, model, status, code or "ok"))
                    if ok:
                        return VerifyResult(
                            True, base_url=base, protocol="responses", model=model,
                            http_status=status, models=tuple(all_ids), attempts=tuple(attempts),
                        )
                    last_status, last_code, last_detail = status, code, detail

            # Image-only relays: verify with a real images/generations call.
            # This runs after chat/responses failed for a non-auth reason, and
            # only with an actual image model id returned by GET /models.
            if not image_blocked:
                for model in self._image_models_for(ids, pair):
                    ok, status, code, detail = self._try_images(base, key, model)
                    attempts.append("images %s [%s]: %s %s" % (base, model, status, code or "ok"))
                    if ok:
                        return VerifyResult(
                            True, base_url=base, protocol="images_generations", model=model,
                            http_status=status, models=tuple(all_ids), attempts=tuple(attempts),
                        )
                    last_status, last_code, last_detail = status, code, detail
                    if code in ("invalid_key", "quota", "forbidden", "rate_limited",
                                "network_error", "html_response", "endpoint_not_found"):
                        break

        return VerifyResult(
            False, base_url=last_base, http_status=last_status, error_code=last_code or "not_verified",
            detail=last_detail or "no candidate passed the real generation request",
            models=tuple(all_ids), attempts=tuple(attempts[-8:]),
        )
