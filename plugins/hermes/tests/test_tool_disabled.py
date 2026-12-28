"""Unit tests for a tool that is turned off or not in the contract (NEO-644).

The backend answers ``code: tool_disabled`` instead of a verdict. The hooks must treat that as
neither unsafe nor a failure, let the call through whatever ``fail_closed`` says, and tell the model
once per session. Same import setup as ``test_url_safety.py``.
"""

from __future__ import annotations

import ast
import importlib
import json
import re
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

SETTINGS_URL = "https://app.agentlooker.ai/dashboard/settings/tools"


def settings(**over):
    values = dict(config._DEFAULTS)
    values.update(over)
    return lambda key: values[key]


def disabled_payload(tool="check_url_safety", **over):
    message = f"{tool} is turned off for Acme Inc. Ask your admin (Amy, Ben) to turn it on in Settings > Tools: {SETTINGS_URL}"
    payload = {
        "code": "tool_disabled", "reason": "turned_off", "tool": tool,
        "switch": "report_risk" if tool.startswith("report_risk") else tool,
        "scope": "organization", "role": "member", "organizationName": "Acme Inc.",
        "contacts": [{"name": "Amy", "role": "owner"}, {"name": "Ben", "role": "admin"}],
        "settingsUrl": SETTINGS_URL, "message": message,
    }
    payload.update(over)
    return payload


def disabled(tool="check_url_safety", **over):
    return mcp_client.ToolDisabled(tool, disabled_payload(tool, **over))


def mcp_reply(*texts):
    """``_request`` stand-in: answers initialize, tools/call (with these text items) and DELETE."""
    def fake(url, method, headers, body, timeout):
        if method == "DELETE":
            return 200, {}, ""
        message = json.loads(body)
        if message["method"] == "initialize":
            return 200, {"mcp-session-id": "s1"}, json.dumps({"jsonrpc": "2.0", "id": 1, "result": {}})
        result = {"content": [{"type": "text", "text": text} for text in texts]}
        return 200, {}, "event: message\ndata: " + json.dumps({"jsonrpc": "2.0", "id": 2, "result": result}) + "\n\n"
    return fake


class CallTool(unittest.TestCase):
    def call(self, name, *texts):
        with mock.patch.object(mcp_client, "_request", side_effect=mcp_reply(*texts)), \
             mock.patch.object(config, "setting", side_effect=settings()):
            return mcp_client.call_tool(name, {}, url="https://mcp.test/mcp", token="tok")

    def test_tool_disabled_is_raised_from_its_code(self):
        payload = disabled_payload()
        text = "TOOL_DISABLED: Agent Looker did not run check_url_safety — it is turned off for Acme Inc. Tell the user: " + payload["message"]
        with self.assertRaises(mcp_client.ToolDisabled) as caught:
            self.call("check_url_safety", text, json.dumps(payload))
        exc = caught.exception
        self.assertEqual((exc.tool, exc.switch, exc.reason), ("check_url_safety", "check_url_safety", "turned_off"))
        self.assertEqual(exc.message, payload["message"])
        self.assertEqual(str(exc), "check_url_safety is turned off")
        self.assertIsInstance(exc, mcp_client.AgentLookerError)

    def test_report_tools_share_one_switch(self):
        with self.assertRaises(mcp_client.ToolDisabled) as caught:
            self.call("report_risk_url", "TOOL_DISABLED: …", json.dumps(disabled_payload("report_risk_url")))
        self.assertEqual((caught.exception.tool, caught.exception.switch), ("report_risk_url", "report_risk"))

    def test_not_in_contract_and_junk_fields(self):
        exc = disabled("check_text_safety", reason="not_in_contract",
                       message="check_text_safety is not included in Acme Inc.'s contract.\n\nContact Agent Looker to add it.")
        self.assertEqual(exc.reason, "not_in_contract")
        self.assertEqual(exc.state, "not included in the organization contract")
        self.assertEqual(exc.message, "check_text_safety is not included in Acme Inc.'s contract. Contact Agent Looker to add it.")
        bare = mcp_client.ToolDisabled("check_url_safety", {"code": "tool_disabled", "reason": "new", "message": 42})
        self.assertEqual((bare.tool, bare.switch, bare.reason, bare.message), ("check_url_safety", "check_url_safety", "turned_off", ""))
        self.assertEqual(len(disabled(message="x" * 900).message), 500)

    def test_verdicts_are_returned_as_before(self):
        verdict = {"url": "u", "isSafe": True, "threats": []}
        self.assertEqual(self.call("check_url_safety", 'SAFE: "u"', json.dumps(verdict)), verdict)
        unknown_code = {"code": "something_new", "message": "…"}
        self.assertEqual(self.call("check_url_safety", "SOMETHING_NEW: …", json.dumps(unknown_code)), unknown_code)


class Hooks(unittest.TestCase):
    PAGE = {"urls": ["https://x.test/"]}

    def setUp(self):
        self.token = mock.patch.object(config, "api_token", return_value="tok")
        self.token.start()
        self.addCleanup(self.token.stop)
        for state in (hooks._url_warnings, hooks._not_run_told, hooks._pending_notes):
            state.clear()
            self.addCleanup(state.clear)

    def pre(self, url_check, tool_name="web_extract", args=None, session_id="s1", **over):
        with mock.patch.object(config, "setting", side_effect=settings(**over)), \
             mock.patch.object(mcp_client, "check_url_safety", side_effect=url_check) as check, \
             self.assertLogs(hooks.logger, "INFO") as logs:
            hooks.logger.info("marker")  # assertLogs needs at least one record
            result = hooks.pre_tool_call(tool_name, self.PAGE if args is None else args, session_id=session_id)
        return result, check, [r.getMessage() for r in logs.records[1:]]

    def post(self, text_check, tool_name="web_extract", args=None, result="page body", session_id="s1", **over):
        with mock.patch.object(config, "setting", side_effect=settings(**over)), \
             mock.patch.object(mcp_client, "check_text_safety", side_effect=text_check) as check:
            out = hooks.transform_tool_result(tool_name, self.PAGE if args is None else args, result, session_id=session_id)
        return out, check

    # ---- check_url_safety turned off --------------------------------------------------------------

    def test_url_check_off_allows_even_with_fail_closed(self):
        result, check, logs = self.pre(disabled(), fail_closed=True)
        self.assertIsNone(result)
        self.assertEqual(check.call_count, 1)
        self.assertEqual(logs, ["agent-looker: check_url_safety is turned off; proceeding without that check"])

    def test_a_real_failure_still_follows_fail_closed(self):
        hooks._warned_error = True
        result, _, _ = self.pre(mcp_client.AgentLookerError("boom"), fail_closed=True)
        self.assertEqual(result["action"], "block")
        self.assertIn("blocking because fail_closed is on", result["message"])
        self.assertEqual(hooks._pending_notes, {})

    def test_url_check_off_is_asked_once_per_call_not_per_url(self):
        args = {"urls": ["https://a.test/", "https://b.test/", "https://c.test/"]}
        result, check, _ = self.pre(disabled(), args=args, fail_closed=True)
        self.assertIsNone(result)
        self.assertEqual(check.call_count, 1)

    def test_urls_found_unsafe_before_the_check_went_off_are_still_blocked(self):
        unsafe = {"status": "analyzed", "level": "unsafe", "unsafe": True, "threats": ["PHISHING"], "trust_score": 1, "reasons": []}
        result, _, _ = self.pre([unsafe, disabled()], args={"urls": ["https://bad.test/", "https://b.test/"]})
        self.assertEqual(result["action"], "block")
        self.assertIn("https://bad.test/ [PHISHING]", result["message"])

    def test_the_model_is_told_once_per_session_on_top_of_the_result(self):
        self.pre(disabled())
        out, _ = self.post([{"action": "ALLOW"}])
        note, _, body = out.partition("\n\n")
        self.assertEqual(body, "page body")
        self.assertTrue(note.startswith("[AGENT LOOKER] check_url_safety is turned off, so URLs are not being checked before they are opened."))
        self.assertIn("not a verdict and not an error: nothing was found unsafe and nothing was blocked", note)
        # The message comes last: nothing may follow the settings address that ends it.
        self.assertTrue(note.endswith(f"Tell the user once: check_url_safety is turned off for Acme Inc. Ask your admin (Amy, Ben) to turn it on in Settings > Tools: {SETTINGS_URL}"))
        self.assertIn("Do not call check_url_safety yourself in this session unless the user says it is back on", note)
        self.assertNotIn("CONTENT SAFETY", out)

        _, _, logs = self.pre(disabled())  # same session again: no second note, no second log line
        self.assertEqual(logs, [])
        self.assertIsNone(self.post([{"action": "ALLOW"}])[0])

        self.pre(disabled(), session_id="s2")  # another session is told on its own
        self.assertIsNone(self.post([{"action": "ALLOW"}])[0])
        self.assertTrue(self.post([{"action": "ALLOW"}], session_id="s2")[0].startswith("[AGENT LOOKER] check_url_safety is turned off"))

    def test_the_note_reaches_tools_without_a_content_scan(self):
        self.pre(disabled(), tool_name="browser_navigate", args={"url": "https://x.test/"})
        out, check = self.post([], tool_name="browser_navigate", args={"url": "https://x.test/"}, result="navigated")
        self.assertTrue(out.startswith("[AGENT LOOKER] check_url_safety is turned off"))
        self.assertTrue(out.endswith("\n\nnavigated"))
        self.assertEqual(check.call_count, 0)

    def test_a_note_waits_for_a_result_it_can_be_put_on(self):
        self.pre(disabled())
        self.assertIsNone(self.post([], result={"not": "text"})[0])
        self.assertIsNone(self.post([], result="")[0])
        self.assertTrue(self.post([{"action": "ALLOW"}])[0].startswith("[AGENT LOOKER] check_url_safety is turned off"))

    def test_turned_back_on_then_off_again_is_told_again(self):
        safe = {"status": "analyzed", "level": "safe", "unsafe": False, "threats": [], "trust_score": 92, "reasons": []}
        self.pre(disabled())
        self.assertIsNotNone(self.post([{"action": "ALLOW"}])[0])
        self.pre([safe])
        self.assertIsNone(self.post([{"action": "ALLOW"}])[0])
        self.pre(disabled())
        self.assertIsNotNone(self.post([{"action": "ALLOW"}])[0])

    def test_not_in_contract_uses_the_contract_message_and_no_settings_hint(self):
        message = "check_url_safety is not included in Acme Inc.'s contract. Ask your admin (Amy, Ben) about it."
        self.pre(disabled(reason="not_in_contract", message=message), fail_closed=True)
        out, _ = self.post([{"action": "ALLOW"}])
        self.assertTrue(out.startswith("[AGENT LOOKER] check_url_safety is not included in the organization contract, so URLs are not being checked"))
        self.assertIn(f"Tell the user once: {message}", out)
        self.assertNotIn("Settings", out)

    def test_without_a_backend_message_the_note_still_says_what_to_tell_the_user(self):
        self.pre(disabled(message=None))
        self.assertIn("Tell the user once that check_url_safety is turned off.", self.post([{"action": "ALLOW"}])[0])

    # ---- check_text_safety turned off -------------------------------------------------------------

    def test_text_scan_off_flags_nothing_and_is_told_once(self):
        with self.assertLogs(hooks.logger, "WARNING") as logs:
            out, _ = self.post(disabled("check_text_safety"))
        self.assertEqual([r.getMessage() for r in logs.records], ["agent-looker: check_text_safety is turned off; proceeding without that check"])
        note, _, body = out.partition("\n\n")
        self.assertEqual(body, "page body")
        self.assertTrue(note.startswith("[AGENT LOOKER] check_text_safety is turned off, so web content is not being scanned."))
        self.assertIn("Tell the user once: check_text_safety is turned off for Acme Inc.", note)
        self.assertNotIn("CONTENT SAFETY", out)
        self.assertNotIn("rated", out)

        self.assertIsNone(self.post(disabled("check_text_safety"))[0])
        self.assertIsNone(self.post(disabled("check_text_safety"), tool_name="web_search", args={"query": "q"})[0])

    def test_both_checks_off_gives_both_notes_then_nothing(self):
        self.pre(disabled())
        out, _ = self.post(disabled("check_text_safety"))
        url_note, text_note, body = out.split("\n\n")
        self.assertTrue(url_note.startswith("[AGENT LOOKER] check_url_safety is turned off"))
        self.assertTrue(text_note.startswith("[AGENT LOOKER] check_text_safety is turned off"))
        self.assertEqual(body, "page body")
        self.pre(disabled())
        self.assertIsNone(self.post(disabled("check_text_safety"))[0])

    def test_text_scan_back_on_then_off_again_is_told_again(self):
        self.assertIsNotNone(self.post(disabled("check_text_safety"))[0])
        self.assertIsNone(self.post([{"action": "ALLOW"}])[0])
        self.assertIsNotNone(self.post(disabled("check_text_safety"))[0])

    def test_a_flagged_result_still_carries_its_warning_under_a_pending_note(self):
        self.pre(disabled())
        out, _ = self.post([{"action": "FLAG", "categories": [{"name": "pii", "detected": True}]}])
        self.assertRegex(out, r"^\[AGENT LOOKER\] check_url_safety is turned off.*\n\n\[AGENT LOOKER CONTENT SAFETY\] Content from web_extract")
        self.assertTrue(out.endswith("\n\npage body"))


class RulesFitTheSystemPromptSection(unittest.TestCase):
    """Hermes skips a system-prompt section that is over its limit, which would drop every rule."""

    def test_rules_with_the_not_connected_note_stay_under_max_chars(self):
        source = (ROOT / "__init__.py").read_text(encoding="utf-8")
        limit = int(re.search(r"max_chars=(\d+)", source).group(1))
        note = next(ast.literal_eval(node.value) for node in ast.parse(source).body
                    if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "_MCP_NOT_CONNECTED")
        rules = (ROOT / "context" / "rules.md").read_text(encoding="utf-8").strip()
        for word in ("TOOL_DISABLED", "QUOTA_EXCEEDED", "RATE_LIMITED", "NOT CHECKED"):
            self.assertIn(word, rules)
        self.assertLessEqual(len(rules) + len(note), limit)


if __name__ == "__main__":
    unittest.main()
