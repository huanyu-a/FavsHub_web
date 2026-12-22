#!/usr/bin/env python3
"""linux.do (Discourse) welfare source -> verified token_keys rows.

linux.do is behind Cloudflare, so this collector reads it through the user's
real browser via the local Kimi WebBridge daemon (127.0.0.1:10086).  It never
stores browser cookies or keys in logs.  Scope is public category 36
「福利羊毛」 posts surfaced by Discourse search over the last N days:

    python scripts/linuxdo_collect.py --days 3 --max-topics 30

Pipeline:
  1. Discourse search for ``sk- after:<date>`` and ``base64 key after:<date>``;
     this finds plaintext relay keys and the base64-obfuscated shares linux.do
     uses to deter simple bots.
  2. Fetch each matching topic's JSON (first 20 posts; 429s are waited out
     politely).  Only posts with a key-like token or base64 marker are returned
     to Python.
  3. Python extracts direct sk-/oc_/nvapi- keys and base64-decoded keys, pairs
     each with API-base candidates from the same post / topic first post.
  4. Every candidate must pass :class:`probe.real_request.RealRequestVerifier`:
     a real chat/completions, Responses-stream, OpenCode-Go or
     images/generations request.  Only passing keys are inserted into the
     local crawler DB as source_id='linux_do', verdict='valid', verified_at>0.
     The normal gated push then publishes them.

The same key parsed from several posts is deduplicated by key_hash + base_url.
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "crawler"))

import crypto  # noqa: E402
from config import load_config  # noqa: E402
from extract.credentials import find_credentials, find_urls  # noqa: E402
from extract.provider import resolve_provider  # noqa: E402
from interfaces import CredentialPair  # noqa: E402
from probe.real_request import RealRequestVerifier  # noqa: E402
from store import db  # noqa: E402

BRIDGE_URL = "http://127.0.0.1:10086/command"
SESSION = "linuxdo-keys"
MAX_BASES_PER_KEY = 4

DIRECT_KEY_RE = re.compile(
    r"(?<![A-Za-z0-9_\-])(?:"
    r"sk-[A-Za-z0-9_\-]{16,220}"
    r"|oc_[A-Za-z0-9_\-]{16,220}"
    r"|nvapi-[A-Za-z0-9_\-]{16,220}"
    r"|gsk_[A-Za-z0-9_\-]{16,220}"
    r"|xai-[A-Za-z0-9_\-]{16,220}"
    r")"
)
B64_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/_-]{24,}={0,2}(?![A-Za-z0-9+/=_-])")

#: OpenCode Go service-account keys do not include an endpoint in the post.
PREFIX_BASE_HINTS = {
    "oc_": "https://opencode.ai/zen/go/v1",
}

NOISE_HOSTS = {"linux.do", "www.linux.do", "cdk.linux.do", "hub.linux.do"}
NOISE_PATH_SUFFIXES = (
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".js", ".css",
    ".zip", ".tar.gz", ".mp4", ".pdf",
)


class BridgeError(RuntimeError):
    pass


def bridge(action: str, args: Dict[str, Any], timeout: float = 60.0,
           session: str = SESSION) -> Dict[str, Any]:
    payload = json.dumps({"action": action, "args": args, "session": session},
                         ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        BRIDGE_URL, data=payload, method="POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            obj = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        raise BridgeError("%s: %s" % (type(exc).__name__, exc)) from exc
    if not obj.get("ok"):
        raise BridgeError(str(obj.get("error") or obj)[:240])
    data = obj.get("data") or {}
    if isinstance(data, dict) and data.get("error") and not data.get("value") and not data.get("success"):
        raise BridgeError(str(data.get("error"))[:240])
    return data


def evaluate(code: str, timeout: float = 300.0) -> str:
    data = bridge("evaluate", {"code": code}, timeout=timeout)
    value = data.get("value")
    if not isinstance(value, str):
        raise BridgeError("browser evaluate returned no string")
    return value


def ensure_linuxdo_page() -> None:
    latest = "https://linux.do/latest"
    try:
        found = bridge("find_tab", {"url": latest}, timeout=20)
    except BridgeError:
        found = {}
    if found.get("success"):
        try:
            bridge("navigate", {"url": latest}, timeout=30)
        except BridgeError:
            pass
    else:
        bridge("navigate", {
            "url": latest, "newTab": True, "group_title": "linux.do 福利 Key 收集",
        }, timeout=60)
    for attempt in range(4):
        time.sleep(4 if attempt == 0 else 5)
        try:
            info = json.loads(evaluate(
                "JSON.stringify({href:location.href,title:document.title,"
                "body:(document.body&&document.body.innerText||'').slice(0,250)})", timeout=25))
            href = str(info.get("href") or "")
            body = str(info.get("body") or "")
            if "linux.do" in href and "/login" not in href and "Just a moment" not in body:
                return
        except Exception:
            pass
        try:
            bridge("navigate", {"url": latest}, timeout=30)
        except BridgeError:
            pass
    raise BridgeError("linux.do page not ready (Cloudflare challenge or login redirect)")


def _js_json(value: Any) -> Any:
    return json.loads(value)


def search_topics(days: int) -> Tuple[List[Dict[str, Any]], List[Any]]:
    after = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d")
    code = r"""
(async () => {
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const after='__AFTER__';
  const queries=['sk- after:'+after, 'base64 key after:'+after];
  const map=new Map(); const errs=[];
  for (const q of queries) {
    try {
      const r=await fetch('/search.json?q='+encodeURIComponent(q),{headers:{Accept:'application/json'},credentials:'include',cache:'no-store'});
      if (r.status===429) { errs.push([q,429]); await sleep(8000); }
      if (!r.ok) { errs.push([q,r.status]); await sleep(2500); continue; }
      const j=await r.json();
      for (const t of (j.topics||[])) {
        if (!map.has(t.id)) map.set(t.id,{id:t.id,title:t.title,created_at:t.created_at,last_posted_at:t.last_posted_at,posts_count:t.posts_count});
      }
    } catch(e) { errs.push([q,String(e).slice(0,90)]); }
    await sleep(2600);
  }
  return JSON.stringify({topics:Array.from(map.values()),errs});
})()
""".replace("__AFTER__", after)
    data = _js_json(evaluate(code, timeout=120))
    return list(data.get("topics") or []), list(data.get("errs") or [])


def fetch_topic_texts(topics: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], List[int]]:
    """Fetch topic JSONs sequentially with polite delay; return (topics, failed ids)."""
    payload = json.dumps([
        {"id": t["id"], "title": t.get("title", ""), "last_posted_at": t.get("last_posted_at")}
        for t in topics
    ], ensure_ascii=False)
    code = r"""
(async () => {
  const topics=__TOPICS__;
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const keyRe=/(?:sk-[A-Za-z0-9_\-]{16,}|(?:oc_|nvapi-|gsk_|xai-|fw_|hf_|pplx-|r8_|csk_)[A-Za-z0-9_\-]{10,}|AIza[0-9A-Za-z_\-]{30,}|[A-Za-z0-9+/_-]{28,}={0,2})/;
  const textOf=(html)=>{
    const d=document.createElement('div'); d.innerHTML=html||'';
    let t=(d.innerText||d.textContent||'').replace(/\u00a0/g,' ').trim();
    const links=[...d.querySelectorAll('a[href]')].map(a=>a.href).filter(h=>/^https?:/i.test(h)&&!t.includes(h));
    if(links.length) t+='\n'+links.join('\n');
    return t.slice(0,50000);
  };
  const hasCandidate=(txt)=>{
    keyRe.lastIndex=0;
    if(keyRe.test(txt)) return true;
    if(/base64/i.test(txt)) return true;
    return false;
  };
  const out=[], failed=[];
  for (const t of topics) {
    let ok=false;
    for (let attempt=0; attempt<2 && !ok; attempt++) {
      try {
        const r=await fetch('/t/'+t.id+'.json',{headers:{Accept:'application/json'},credentials:'include',cache:'no-store'});
        if(r.status===429){ await sleep(9000); continue; }
        if(!r.ok){ failed.push(t.id); ok=true; break; }
        const j=await r.json(); ok=true;
        const posts=(j.post_stream?.posts||[]).map(p=>({n:p.post_number,u:p.username,at:p.created_at,text:textOf(p.cooked)}));
        if(!posts.length){ break; }
        const first=posts[0];
        const matched=posts.slice(1).filter(p=>hasCandidate(p.text));
        out.push({id:j.id,title:j.title,slug:j.slug,created_at:j.created_at,last_posted_at:t.last_posted_at,posts_count:j.posts_count,first:first,matched:matched});
      } catch(e) { failed.push(t.id); ok=true; }
    }
    await sleep(1900);
  }
  return JSON.stringify({topics:out,failed});
})()
""".replace("__TOPICS__", payload)
    data = _js_json(evaluate(code, timeout=360))
    return list(data.get("topics") or []), [int(x) for x in (data.get("failed") or [])]


def direct_keys(text: str) -> List[str]:
    found: List[str] = []
    for key in list(find_credentials(text)) + list(DIRECT_KEY_RE.findall(text)):
        if key and key not in found:
            found.append(key)
    return found


def base64_keys(text: str) -> List[str]:
    """Decode simple base64-obfuscated shares (linux.do's anti-bot convention)."""
    found: List[str] = []
    plain = re.sub(r"https?://\S+", " ", text or "")
    for match in B64_TOKEN_RE.finditer(plain):
        token = match.group(0)
        if len(token) > 400:
            continue
        for decoder in (base64.b64decode, base64.urlsafe_b64decode):
            try:
                decoded = decoder(token + "=" * (-len(token) % 4)).decode("utf-8", "ignore").strip()
            except Exception:
                continue
            candidates = direct_keys(decoded)
            if candidates:
                for key in candidates:
                    if key not in found:
                        found.append(key)
                break
    return found


def _is_noise_url(url: str) -> bool:
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return True
    host = (parts.hostname or "").lower()
    path = parts.path.lower()
    if not parts.scheme.startswith("http") or not host:
        return True
    if host in NOISE_HOSTS or host.endswith(".ldstatic.com") or host.endswith("ldstatic.com"):
        return True
    if any(path.endswith(suffix) for suffix in NOISE_PATH_SUFFIXES):
        return True
    return False


def base_candidates(key: str, post_text: str, first_text: str) -> List[str]:
    urls: List[str] = []
    for text in (post_text, first_text):
        for url in find_urls(text or ""):
            if _is_noise_url(url) or url in urls:
                continue
            urls.append(url)

    def score(url: str) -> int:
        parts = urllib.parse.urlsplit(url)
        host = (parts.hostname or "").lower()
        path = parts.path.lower()
        value = 0
        if "/v1" in path:
            value += 2
        if "api" in host:
            value += 1
        return value

    # Prefer obvious API bases, but preserve first-appearance order otherwise.
    urls = sorted(enumerate(urls), key=lambda item: (-score(item[1]), item[0]))
    out = [u for _, u in urls]
    for prefix, hinted in PREFIX_BASE_HINTS.items():
        if key.startswith(prefix) and hinted not in out:
            out.append(hinted)
    return out[:MAX_BASES_PER_KEY]


def _post_time(created_at: str) -> str:
    try:
        dt = datetime.fromisoformat((created_at or "").replace("Z", "+00:00"))
        return dt.astimezone(timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")
    except ValueError:
        return ""


def _save_verified(conn, cfg, topic: Dict[str, Any], key: str, base: str,
                   post_number: int, result: Any, dry_run: bool) -> Tuple[str, str]:
    """Store one passing pair; returns ('inserted'|'updated'|'exists_other_base', id)."""
    pair = CredentialPair(
        key=key, base_url=base, provider="", models=(),
        confidence="high", origin="post", source_id="linux_do",
        source_tid=int(topic["id"]),
    )
    key_hash = pair.hash()
    key_masked = pair.mask()
    existing = conn.execute(
        "SELECT id, base_url FROM token_keys WHERE key_hash = ? ORDER BY id LIMIT 1",
        (key_hash,),
    ).fetchone()
    if existing is not None and (existing["base_url"] or "") != base:
        return "exists_other_base", existing["id"]
    models = list(getattr(result, "models", ()) or [])[:20] or [result.model]
    provider = resolve_provider(key, base, "")
    now = db.now_ts()
    record = {
        "id": db.new_id(),
        "source_id": "linux_do",
        "source_tid": int(topic["id"]),
        "source_url": "https://linux.do/t/topic/%s" % topic["id"],
        "source_title": topic.get("title") or "",
        "source_author": (topic.get("first") or {}).get("u") or "",
        "key_masked": key_masked,
        "key_hash": key_hash,
        "key_encrypted": crypto.encrypt_secret(key, cfg.fernet_key) if cfg.fernet_key else None,
        "base_url": base,
        "provider": provider,
        "models": db.models_to_json(models),
        "source": "post",
        "confidence": "high",
        "verdict": "valid",
        "first_seen_at": now,
        "last_probe_at": now,
        "post_time": _post_time(topic.get("created_at") or ""),
        "deal_status": "published",
        "note": "linux.do #%s via real %s (%s)" % (post_number, result.protocol, result.model),
    }
    if dry_run:
        return ("exists" if existing is not None else "inserted"), (existing["id"] if existing is not None else "")
    cid = db.upsert_token_key(conn, record)
    db.update_verdict(conn, cid, "valid", 0, last_probe_at=now)
    db.set_verification(conn, cid, True, protocol=result.protocol, model=result.model, ts=now)
    return ("updated" if existing is not None else "inserted"), cid


def main(argv: Optional[List[str]] = None) -> int:
    global SESSION
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--days", type=int, default=3)
    parser.add_argument("--max-topics", type=int, default=30)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--session", default=SESSION)
    args = parser.parse_args(argv)

    SESSION = args.session
    cfg = load_config()
    if not cfg.fernet_key:
        print("[linux.do] FERNET_KEY unset; cannot store verified keys", file=sys.stderr)
        return 0
    try:
        ensure_linuxdo_page()
        topics, search_errs = search_topics(args.days)
    except BridgeError as exc:
        print("[linux.do] bridge unavailable: %s" % exc, file=sys.stderr)
        return 0

    seen_path = Path(cfg.db_path).parent / "linuxdo_seen.json"
    try:
        seen = json.loads(seen_path.read_text(encoding="utf-8"))
    except Exception:
        seen = {}
    fresh = [t for t in topics
             if seen.get(str(t["id"])) != t.get("last_posted_at")]
    fresh.sort(key=lambda t: str(t.get("last_posted_at") or ""), reverse=True)
    fresh = fresh[: max(0, args.max_topics)]
    if not fresh:
        print("[linux.do] topics=%d new=0 search_errs=%d" % (len(topics), len(search_errs)))
        return 0

    try:
        raw_topics, failed = fetch_topic_texts(fresh)
    except BridgeError as exc:
        print("[linux.do] bridge fetch failed: %s" % exc, file=sys.stderr)
        return 0

    conn = db.connect(cfg.db_path)
    db.init_db(conn)
    verifier = RealRequestVerifier(cfg)
    stats = {"topics": len(raw_topics), "candidates": 0, "passed": 0,
             "inserted": 0, "updated": 0, "exists_other_base": 0,
             "failed": 0, "dry": 0}
    fail_codes: Dict[str, int] = {}
    passed: List[str] = []
    try:
        for topic in raw_topics:
            first = topic.get("first") or {}
            first_text = first.get("text") or ""
            key_posts: Dict[str, Tuple[int, str]] = {}
            for post in [first] + list(topic.get("matched") or []):
                text = post.get("text") or ""
                number = int(post.get("n") or 0)
                for key in direct_keys(text) + base64_keys(text):
                    if key not in key_posts:
                        key_posts[key] = (number, text)
            for key, (post_number, post_text) in key_posts.items():
                stats["candidates"] += 1
                chosen = None
                last_code = "no_base_url"
                for base in base_candidates(key, post_text, first_text):
                    pair = CredentialPair(
                        key=key, base_url=base, provider="", models=(),
                        confidence="high", origin="post", source_id="linux_do",
                        source_tid=int(topic["id"]),
                    )
                    try:
                        result = verifier.verify(pair)
                    except Exception as exc:
                        last_code = "verify_exception:%s" % type(exc).__name__
                        continue
                    if result.ok:
                        chosen = (base, result)
                        break
                    last_code = result.error_code or "failed"
                if chosen is None:
                    stats["failed"] += 1
                    fail_codes[last_code] = fail_codes.get(last_code, 0) + 1
                    continue
                stats["passed"] += 1
                base, result = chosen
                if args.dry_run:
                    stats["dry"] += 1
                    passed.append("%s | %s | %s | %s" % (topic["id"], base, result.protocol, result.model))
                    continue
                outcome, cid = _save_verified(conn, cfg, topic, key, base, post_number, result,
                                              dry_run=False)
                if outcome in stats:
                    stats[outcome] += 1
                print("[linux.do] PASS topic=%s base=%s protocol=%s model=%s id=%s" % (
                    topic["id"], base, result.protocol, result.model, cid[:8]))
        if not args.dry_run:
            for topic in raw_topics:
                seen[str(topic["id"])] = topic.get("last_posted_at")
            # Keep the state file bounded (latest 1000 seen topics).
            if len(seen) > 1000:
                keep_ids = {str(t["id"]) for t in topics}
                for k in list(seen):
                    if k not in keep_ids:
                        del seen[k]
            try:
                seen_path.write_text(json.dumps(seen, ensure_ascii=False), encoding="utf-8")
            except OSError:
                pass
    finally:
        conn.close()
    print("[linux.do] " + " ".join("%s=%s" % (k, v) for k, v in stats.items())
          + " fail_codes=" + json.dumps(fail_codes, sort_keys=True)
          + " fetch_failed=%d" % len(failed))
    if args.dry_run and passed:
        for line in passed:
            print("[linux.do] dry-pass " + line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
