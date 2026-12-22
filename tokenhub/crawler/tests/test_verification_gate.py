"""Integration tests for main._verify_publishable (2026-12-22 gate)."""
from __future__ import annotations

import os
import sys
import types
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import crypto  # noqa: E402
import main  # noqa: E402
from store import db  # noqa: E402
from probe.real_request import VerifyResult  # noqa: E402

FAKE_KEY = "sk-TESTFAKE" + "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0"


class FakeVerifier:
    def __init__(self, result):
        self.result = result
        self.calls = 0

    def verify(self, pair):
        self.calls += 1
        return self.result


class VerificationGateTests(unittest.TestCase):
    def setUp(self):
        self.conn = db.connect_in_memory()
        db.init_db(self.conn)
        self.fernet = crypto.generate_fernet_key().decode()
        self.cfg = types.SimpleNamespace(fernet_key=self.fernet)
        self.cid = db.upsert_token_key(self.conn, {
            "id": db.new_id(),
            "source_id": "linux_sb",
            "source_tid": 1,
            "key_masked": "sk-TE***",
            "key_hash": "h1",
            "key_encrypted": crypto.encrypt_secret(FAKE_KEY, self.fernet),
            "base_url": "https://old.example.test",
            "provider": "old.example.test",
            "models": db.models_to_json(["m1"]),
            "source": "post",
            "confidence": "high",
        })
        db.update_verdict(self.conn, self.cid, "valid", 0)

    def tearDown(self):
        self.conn.close()

    def test_pass_sets_verified_and_adopts_corrected_base(self):
        outcome = VerifyResult(
            True, base_url="https://old.example.test/v1",
            protocol="chat_completions", model="m1", http_status=200,
            models=("m1", "m2"),
        )
        result = main.CycleResult()
        main._verify_publishable(
            self.conn, self.cfg, {"verifier": FakeVerifier(outcome)}, result
        )
        row = db.get_token_key(self.conn, self.cid)
        self.assertGreater(row["verified_at"], 0)
        self.assertEqual("valid", row["verdict"])
        self.assertEqual("https://old.example.test/v1", row["base_url"])
        self.assertEqual("old.example.test", row["provider"])
        self.assertEqual("chat_completions", row["verify_protocol"])
        self.assertEqual("m1", row["verify_model"])
        self.assertEqual('["m1", "m2"]', row["models"])
        self.assertEqual(1, result.real_verified)
        self.assertEqual(0, result.real_verify_failed)

    def test_failure_revokes_verified_and_demotes_valid_to_unknown(self):
        db.set_verification(self.conn, self.cid, True,
                            protocol="chat_completions", model="m1")
        outcome = VerifyResult(
            False, base_url="https://old.example.test",
            http_status=200, error_code="unexpected_reply", detail="no pong",
        )
        result = main.CycleResult()
        main._verify_publishable(
            self.conn, self.cfg, {"verifier": FakeVerifier(outcome)}, result
        )
        row = db.get_token_key(self.conn, self.cid)
        self.assertEqual(0, row["verified_at"])
        self.assertEqual("unknown", row["verdict"])
        self.assertIn("unexpected_reply", row["verify_error"])
        self.assertEqual("https://old.example.test", row["base_url"])
        self.assertEqual(1, result.real_verify_failed)


if __name__ == "__main__":
    unittest.main()
