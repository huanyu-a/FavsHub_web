"""Tests for :mod:`probe.real_request` - the 2026-12-22 publish gate.

Self-contained: one fake transport, no network, and a ``sk-TESTFAKE`` relay
credential (07 §8.5).  Regression focus: HTML 200, canned JSON notices,
Responses-only relays, and root -> ``/v1`` / ``/url`` base URL correction.
"""
from __future__ import annotations

import json
import os
import sys
import unittest
import base64

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from interfaces import CredentialPair  # noqa: E402
from probe.real_request import (  # noqa: E402
    EXPECTED_WORD,
    RealRequestVerifier,
    candidate_bases,
)

FAKE_KEY = "sk-TESTFAKE" + "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0"
JSON = "application/json"
HTML = "text/html; charset=utf-8"


def pair(base_url: str, models=("gpt-4o-mini",)) -> CredentialPair:
    return CredentialPair(
        key=FAKE_KEY, base_url=base_url, provider="", models=tuple(models),
        confidence="high", origin="post", source_id="linux_sb", source_tid=1,
    )


class FakeTransport:
    def __init__(self, handler):
        self.handler = handler
        self.calls = []

    def __call__(self, method, url, headers, body):
        self.calls.append((method, url, headers, body))
        return self.handler(method, url, headers, body)

    def methods(self):
        return [c[0] for c in self.calls]

    def urls(self):
        return [c[1] for c in self.calls]


def chat_pong(_body):
    return (200, JSON, json.dumps({
        "choices": [{"message": {"role": "assistant", "content": EXPECTED_WORD}}],
    }))


def notice_json(_body):
    # Exact shape measured from free.hiyo.top 2026-12-22.  HTTP 200 + choices
    # non-empty must still NOT be accepted.
    return (200, JSON, json.dumps({
        "id": "chatcmpl-freeblock000",
        "object": "chat.completion",
        "model": "notice",
        "choices": [{
            "index": 0,
            "message": {
                "role": "assistant",
                "content": "本站仅限主流 Coding 客户端/CLI 使用，支持：Codex、Claude Code。当前客户端不支持。",
            },
            "finish_reason": "stop",
        }],
    }, ensure_ascii=False))


class CandidateBaseTests(unittest.TestCase):
    def test_root_gets_v1_candidate(self):
        self.assertEqual(
            ["https://relay.example.test", "https://relay.example.test/v1"],
            candidate_bases("https://relay.example.test"),
        )
        self.assertEqual(
            ["https://relay.example.test/v1"],
            candidate_bases("https://relay.example.test/v1/"),
        )

    def test_url_label_typo_gets_origin_and_v1(self):
        self.assertEqual([
            "https://free.hiyo.top/url",
            "https://free.hiyo.top",
            "https://free.hiyo.top/v1",
        ], candidate_bases("https://free.hiyo.top/url"))

    def test_key_in_path_keeps_original_and_tries_origin(self):
        base = "https://freeapi.site/sk-" + "c" * 32
        self.assertEqual([
            base, "https://freeapi.site", "https://freeapi.site/v1",
        ], candidate_bases(base))


class ChatVerificationTests(unittest.TestCase):
    def test_real_chat_pong_passes(self):
        def handler(method, url, _headers, body):
            if method == "GET":
                return 200, JSON, '{"data":[{"id":"gpt-4o-mini"}]}'
            self.assertTrue(url.endswith("/v1/chat/completions"))
            sent = json.loads(body.decode("utf-8"))
            self.assertEqual("gpt-4o-mini", sent["model"])
            self.assertEqual(16, sent["max_tokens"])
            self.assertIn("pong", sent["messages"][0]["content"])
            self.assertIn("Bearer " + FAKE_KEY, dict(_headers)["Authorization"])
            return chat_pong(body)

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://relay.example.test/v1")
        )
        self.assertTrue(result.ok)
        self.assertEqual("chat_completions", result.protocol)
        self.assertEqual("gpt-4o-mini", result.model)
        self.assertEqual("https://relay.example.test/v1", result.base_url)
        self.assertEqual(1, transport.methods().count("POST"))

    def test_html_200_is_not_valid(self):
        transport = FakeTransport(
            lambda method, _url, _headers, _body: (200, HTML, "<!doctype html><html></html>")
        )
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://api.kunyou.asia/v1")
        )
        self.assertFalse(result.ok)
        self.assertEqual("html_response", result.error_code)
        self.assertEqual(1, transport.methods().count("POST"))

    def test_canned_200_json_notice_is_not_valid(self):
        def handler(method, _url, _headers, body):
            if method == "GET":
                return 200, HTML, "<!doctype html><html></html>"
            return notice_json(body)

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://free.hiyo.top/url", models=("GPT-5", "DeepSeek"))
        )
        self.assertFalse(result.ok)
        self.assertEqual("unexpected_reply", result.error_code)
        self.assertNotIn("https://free.hiyo.top/v1/responses", transport.urls())
        self.assertIn("https://free.hiyo.top/chat/completions", transport.urls())

    def test_responses_only_relay_passes_after_chat_404(self):
        sse = (
            'event: response.output_text.delta\n'
            'data: {"type":"response.output_text.delta","delta":"pong"}\n\n'
            'event: response.completed\n'
            'data: {"type":"response.completed","response":{"status":"completed"}}\n\n'
        )

        def handler(method, url, _headers, _body):
            if method == "GET" and url.endswith("/models"):
                return 404, JSON, '{"error":"not found"}'
            if method == "POST" and url.endswith("/chat/completions"):
                return 404, JSON, '{"error":{"message":"Use /v1/responses"}}'
            if method == "POST" and url.endswith("/responses"):
                return 200, "text/event-stream", sse
            return 404, JSON, "{}"

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://openminds.one/v1", models=("gpt-6.1-sol",))
        )
        self.assertTrue(result.ok)
        self.assertEqual("responses", result.protocol)
        self.assertEqual("https://openminds.one/v1", result.base_url)
        self.assertEqual(2, transport.methods().count("POST"))  # chat + responses

    def test_response_created_alone_is_not_enough(self):
        sse = (
            'event: response.created\n'
            'data: {"type":"response.created","response":{"status":"in_progress"}}\n\n'
        )

        def handler(method, url, _headers, _body):
            if method == "GET":
                return 404, JSON, "{}"
            if url.endswith("/chat/completions"):
                return 404, JSON, "{}"
            return 200, "text/event-stream", sse

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://openminds.one/v1", models=("gpt-6.1-sol",))
        )
        self.assertFalse(result.ok)
        self.assertEqual("incomplete_stream", result.error_code)

    def test_403_insufficient_quota_is_failure_not_valid(self):
        def handler(method, url, _headers, _body):
            if method == "GET":
                return 200, JSON, '{"data":[{"id":"deepseek-v4.1-flash"}]}'
            return 403, JSON, '{"error":{"message":"Insufficient user quota"}}'

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://api.baiyulabs.com/v1", models=())
        )
        self.assertFalse(result.ok)
        self.assertEqual("quota", result.error_code)
        self.assertNotIn("/responses", " ".join(transport.urls()))

    def test_image_only_relay_passes_with_real_image_payload(self):
        png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 1600).decode()

        def handler(method, url, _headers, _body):
            if method == "GET" and url.endswith("/models"):
                return 200, JSON, '{"data":[{"id":"gpt-image-2"}]}'
            if url.endswith("/chat/completions"):
                return 404, JSON, '{"error":{"message":"model_not_found"}}'
            if url.endswith("/responses"):
                return 404, JSON, "{}"
            if url.endswith("/images/generations"):
                return 200, JSON, json.dumps({
                    "created": 1, "data": [{"b64_json": png_b64, "mime": "image/png"}],
                })
            return 404, JSON, "{}"

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://image.example.test/v1", models=())
        )
        self.assertTrue(result.ok)
        self.assertEqual("images_generations", result.protocol)
        self.assertEqual("gpt-image-2", result.model)
        self.assertIn("https://image.example.test/v1/images/generations", transport.urls())

    def test_opencode_go_requests_carry_session_header(self):
        seen_headers = []

        def handler(method, _url, headers, _body):
            seen_headers.append(dict(headers))
            if method == "GET":
                return 200, JSON, '{"data":[{"id":"deepseek-v4.1-flash"}]}'
            return chat_pong(_body)

        result = RealRequestVerifier(transport=FakeTransport(handler)).verify(
            pair("https://opencode.ai/zen/go/v1", models=("deepseek-v4.1-flash",))
        )
        self.assertTrue(result.ok)
        self.assertTrue(any(h.get("x-opencode-session", "").startswith("ses_")
                            for h in seen_headers))


class BaseCorrectionTests(unittest.TestCase):
    def test_root_fails_then_v1_pong_passes_and_is_returned(self):
        def handler(method, url, _headers, _body):
            if url == "https://relay.example.test/models":
                return 200, HTML, "<!doctype html><html></html>"
            if url == "https://relay.example.test/chat/completions":
                return 200, HTML, "<!doctype html><html></html>"
            if url == "https://relay.example.test/v1/models":
                return 200, JSON, '{"data":[{"id":"m-chat"}]}'
            if url == "https://relay.example.test/v1/chat/completions":
                return chat_pong(_body)
            return 404, JSON, "{}"

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://relay.example.test", models=("m-chat",))
        )
        self.assertTrue(result.ok)
        self.assertEqual("https://relay.example.test/v1", result.base_url)
        self.assertEqual("m-chat", result.model)

    def test_url_label_fails_root_pong_passes(self):
        def handler(method, url, _headers, body):
            if method == "GET":
                if url == "https://free.hiyo.top/models":
                    return 401, JSON, '{"message":"Invalid API key"}'
                return 200, HTML, "<!doctype html><html></html>"
            if url == "https://free.hiyo.top/chat/completions":
                return chat_pong(body)
            return 200, HTML, "<!doctype html><html></html>"

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://free.hiyo.top/url", models=("GPT-5",))
        )
        self.assertTrue(result.ok)
        self.assertEqual("https://free.hiyo.top", result.base_url)
        self.assertEqual("chat_completions", result.protocol)


class RedactionAndHelpersTests(unittest.TestCase):
    def test_key_is_never_in_result_or_attempts(self):
        def handler(method, _url, _headers, _body):
            if method == "GET":
                return 200, JSON, '{"data":[{"id":"gpt-4o-mini"}]}'
            return 401, JSON, '{"error":{"message":"Invalid key ' + FAKE_KEY + '"}}'

        transport = FakeTransport(handler)
        result = RealRequestVerifier(transport=transport).verify(
            pair("https://relay.example.test/v1")
        )
        self.assertFalse(result.ok)
        self.assertEqual("invalid_key", result.error_code)
        self.assertNotIn(FAKE_KEY, repr(result))
        self.assertIn("<redacted>", result.detail)

    def test_missing_model_falls_back_and_still_requires_pong(self):
        sent = []

        def handler(method, url, _headers, body):
            if method == "GET":
                return 404, JSON, "{}"
            sent.append(json.loads(body.decode("utf-8"))["model"])
            return 200, JSON, json.dumps({"choices": []})

        result = RealRequestVerifier(transport=FakeTransport(handler)).verify(
            pair("https://relay.example.test/v1", models=())
        )
        self.assertFalse(result.ok)
        self.assertEqual("invalid_response", result.error_code)
        self.assertEqual("gpt-4o-mini", sent[0])
        self.assertLessEqual(len(sent), 3)


if __name__ == "__main__":
    unittest.main()
