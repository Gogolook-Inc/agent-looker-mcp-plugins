"""Unit tests for the "credits are running low" notice (NEO-653).

A check that ran reports the account's allowance in its ``billing`` block. With a tenth of it or
less left, the hooks tell the model once per session, on top of the next tool result. The notice
changes no verdict and blocks nothing. Same import setup as ``test_url_safety.py``.
"""

from __future__ import annotations

import importlib
import json
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
PKG = "agent_looker_hermes_under_test"
if PKG not in sys.modules:
    stub = types.ModuleType(PKG)
    stub.__path__ = [str(ROOT)]  # type: ignore[attr-defined]
    sys.modules[PKG] = stub

config = importlib.import_module(f"{PKG}.config")
mcp_client = importlib.import_module(f"{PKG}.mcp_client")
hooks = importlib.import_module(f"{PKG}.hooks")

RESETS_AT = "2027-01-11T16:00:00.000Z"
DASHBOARD = "https://app.example/dashboard"
LOW = ("[AGENT LOOKER] This account is running low on credits for the checks: 17 of 200 left for this period, "
       f"and the allowance resets at {RESETS_AT}.")


def settings(**over):
    values = dict(config._DEFAULTS)
    values.update(over)
    return lambda key: values[key]


def billing(remaining, **over):
    block = {"creditsCharged": 3, "cached": False, "analysis": "quick", "scope": "personal", "remaining": remaining,
             "monthlyLimit": 200, "usedThisMonth": None if remaining is None else 200 - remaining,
             "resetsAt": "2027-01-12T00:00:00+08:00"}
    block.update(over)
    return block


WALLET = billing(5, scope="organization", monthlyLimit=None, usedThisMonth=None, resetsAt=None)
SHARED = billing(None, scope="organization", monthlyLimit=None, usedThisMonth=None, resetsAt=None)
MEMBER = billing(None, scope="organization", monthlyLimit=1000, usedThisMonth=950)


def url_verdict(block, **over):
    verdict = {"status": "analyzed", "level": "safe", "unsafe": False, "threats": [], "trust_score": 92,
               "reasons": [], "billing": block}
    verdict.update(over)
    return verdict


def scan(block, action="ALLOW"):
    return {"action": action, "prompt_attack": {"detected": False}, "categories": [], "billing": block}


class Credits(unittest.TestCase):
    def test_a_personal_allowance_is_low_at_a_tenth_or_less_and_not_at_zero(self):
        self.assertEqual(hooks._credits(billing(150)),
                         {"remaining": 150, "limit": 200, "resets_at": RESETS_AT, "low": False})
        self.assertFalse(hooks._credits(billing(21))["low"])
        self.assertTrue(hooks._credits(billing(20))["low"])
        self.assertTrue(hooks._credits(billing(1))["low"])
        self.assertFalse(hooks._credits(billing(0))["low"])

    def test_a_member_limit_has_no_remaining_so_it_is_the_limit_less_what_is_used(self):
        self.assertEqual(hooks._credits(MEMBER), {"remaining": 50, "limit": 1000, "resets_at": RESETS_AT, "low": True})
        self.assertEqual(hooks._credits(dict(MEMBER, usedThisMonth=1200))["remaining"], 0)

    def test_no_allowance_to_compare_with_is_none(self):
        for block in (WALLET, SHARED, None, "x", billing(0, monthlyLimit=0, usedThisMonth=0),
                      billing(17, monthlyLimit="200"), billing(17, monthlyLimit=True)):
            self.assertIsNone(hooks._credits(block), block)

    def test_the_url_wrapper_passes_the_billing_block_on(self):
        payload = {"url": "u", "isSafe": True, "billing": billing(17)}
        with mock.patch.object(mcp_client, "call_tool", return_value=payload):
            self.assertEqual(mcp_client.check_url_safety("u")["billing"], billing(17))
        with mock.patch.object(mcp_client, "call_tool", return_value={"url": "u", "isSafe": True}):
            self.assertIsNone(mcp_client.check_url_safety("u")["billing"])


class Hooks(unittest.TestCase):
    PAGE = {"urls": ["https://x.test/"]}

    def setUp(self):
        for patch in (mock.patch.object(config, "api_token", return_value="tok"),
                      mock.patch.object(config, "dashboard_url", return_value=DASHBOARD)):
            patch.start()
            self.addCleanup(patch.stop)
        for state in (hooks._url_warnings, hooks._not_run_told, hooks._pending_notes, hooks._low_credits_told):
            state.clear()
            self.addCleanup(state.clear)

    def pre(self, verdict, session_id="s1", **over):
        with mock.patch.object(config, "setting", side_effect=settings(**over)), \
             mock.patch.object(mcp_client, "check_url_safety", return_value=verdict):
            return hooks.pre_tool_call("web_extract", self.PAGE, session_id=session_id)

    def post(self, verdict, session_id="s1", result="page body"):
        with mock.patch.object(config, "setting", side_effect=settings()), \
             mock.patch.object(mcp_client, "check_text_safety", return_value=verdict):
            return hooks.transform_tool_result("web_extract", self.PAGE, result, session_id=session_id)

    def test_plenty_left_says_nothing(self):
        self.assertIsNone(self.pre(url_verdict(billing(150))))
        self.assertIsNone(self.post(scan(billing(21))))
        self.assertEqual(hooks._pending_notes, {})

    def test_low_is_told_once_per_session_on_top_of_the_result_and_nothing_is_blocked(self):
        self.assertIsNone(self.pre(url_verdict(billing(17))))  # the call goes through
        out = self.post(scan(billing(14)))
        self.assertTrue(out.startswith(LOW), out)
        self.assertTrue(out.endswith("\n\npage body"))
        self.assertIn(f"usage is shown at {DASHBOARD}/settings/usage.", out)
        self.assertIn("the check ran and its result stands, and nothing was blocked", out)
        self.assertNotRegex(out, r"(?i)flagged|unsafe|buy")
        self.assertEqual(out.count("running low"), 1)

        self.assertIsNone(self.pre(url_verdict(billing(11))))
        self.assertIsNone(self.post(scan(billing(8))))  # the same session is not told again
        self.assertIsNone(self.pre(url_verdict(billing(5)), session_id="s2"))
        self.assertIn("5 of 200 left", self.post(scan(billing(2)), session_id="s2"))  # another session is

    def test_the_content_scan_alone_tells_too(self):
        out = self.post(scan(billing(17)))
        self.assertTrue(out.startswith(LOW), out)

    def test_a_member_with_a_monthly_limit_is_told_and_wallets_and_an_empty_allowance_are_not(self):
        self.pre(url_verdict(MEMBER))
        self.assertIn("50 of 1000 left for this period", hooks._pending_notes["s1"][0])
        for block in (WALLET, SHARED, billing(0), None):
            self.pre(url_verdict(block), session_id="s2")
            self.post(scan(block), session_id="s2")
        self.assertNotIn("s2", hooks._pending_notes)

    def test_not_said_with_a_block_or_a_flagged_result_and_said_with_the_next_one(self):
        blocked = self.pre(url_verdict(billing(17), unsafe=True, level="unsafe", threats=["PHISHING"]))
        self.assertEqual(blocked["action"], "block")
        self.assertNotIn("running low", blocked["message"])
        self.assertEqual(hooks._pending_notes, {})
        flagged = self.post(scan(billing(17), action="FLAG"))
        self.assertNotIn("running low", flagged)
        self.assertTrue(self.post(scan(billing(17), action="UNKNOWN")).startswith(LOW))  # not scanned, still a notice

    def test_back_above_the_threshold_and_low_again_is_told_again(self):
        self.assertTrue(self.post(scan(billing(17))).startswith(LOW))
        self.assertIsNone(self.post(scan(billing(0))))    # used up: still told
        self.assertIsNone(self.post(scan(billing(17))))
        self.assertIsNone(self.post(scan(billing(200))))  # the allowance has reset
        self.assertIn("9 of 200 left", self.post(scan(billing(9))))


if __name__ == "__main__":
    unittest.main()
