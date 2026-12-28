"""Minimal Streamable HTTP MCP client (stdlib only) for calling Agent Looker tools from hooks.

Mirrors the Claude Code plugin's ``web-checker.mjs``: one ``initialize`` to get a session id, one
``tools/call``, then a best-effort ``DELETE`` of the session. Responses may be plain JSON or SSE.
"""

from __future__ import annotations

import json
import logging
import math
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from . import config

logger = logging.getLogger(__name__)

PROTOCOL_VERSION = "2024-11-05"


class AgentLookerError(Exception):
    """Transport, protocol or tool-level failure."""


# What to tell the user for each account state the backend refuses with (HTTP 401
# ``error_description``); the backend sends no sentence of its own.
ACCOUNT_STATES: Dict[str, str] = {
    "account_removed": ("This account was removed from its Agent Looker organization. Ask an organization admin "
                        "for a new invitation; the checks resume once it is accepted."),
    "membership_pending": ("This account is waiting for an Agent Looker organization admin to approve its request "
                           "to join. The checks start once it is approved."),
    "membership_declined": ("The request to join the Agent Looker organization was declined. Ask an organization "
                            "admin about it."),
    "organization_suspended": ("The Agent Looker organization is suspended. Contact Agent Looker; the checks "
                               "resume once it is active again."),
}


class AuthError(AgentLookerError):
    """401 from the MCP endpoint: no token, a rejected one, or an account the backend refuses.

    ``state`` is the backend's ``error_description`` when it is one of ``ACCOUNT_STATES`` (the token is
    fine, the account is not; signing in again does not help), and the message is then the sentence
    for the user. Otherwise ``state`` is empty.
    """

    def __init__(self, message: str, state: str = ""):
        super().__init__(message)
        self.state = state


def _utc_instant(value: Any) -> str:
    """An ISO 8601 time with an offset, normalised to UTC (``2027-01-11T16:00:00.000Z``); empty for
    anything else."""
    if not isinstance(value, str) or not value.strip():
        return ""
    text = value.strip()
    try:
        parsed = datetime.fromisoformat(text[:-1] + "+00:00" if text[-1] in "Zz" else text)
    except ValueError:
        return ""
    if parsed.tzinfo is None:
        return ""
    return parsed.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class NotRun(AgentLookerError):
    """The backend answered, but ran nothing; ``code`` says why (the JSON ``code`` of the answer).

    Not a verdict: nothing was checked and nothing was found unsafe. Callers handle it before their
    generic error path.

    * ``tool`` -- the tool that was called.
    * ``message`` -- the backend's sentence for the user (who to ask, where to go, when to retry), on
      one line and capped; empty when the backend sent none.
    * ``details_url`` -- the usage page sent with ``quota_exceeded`` and ``rate_limited``, else empty.
    """

    code = ""
    MESSAGE_MAX_CHARS = 500
    URL_MAX_CHARS = 300

    def __init__(self, tool: str, payload: Dict[str, Any]):
        self.tool = str(payload.get("tool") or tool)
        message = payload.get("message")
        self.message = " ".join(message.split())[:self.MESSAGE_MAX_CHARS] if isinstance(message, str) else ""
        url = payload.get("dashboardUrl")
        self.details_url = url if (isinstance(url, str) and len(url) <= self.URL_MAX_CHARS
                                   and re.fullmatch(r"https?://\S+", url)) else ""
        super().__init__(f"{self.tool} {self.why}")

    @property
    def why(self) -> str:
        """Why the tool did not run, to follow its name in a sentence."""
        return "did not run"


class ToolDisabled(NotRun):
    """``code: tool_disabled`` -- the tool is turned off for the organization or the account, or is not
    in the organization's contract. A deliberate setting, not a failure.

    * ``switch`` -- the setting that is off (``check_url_safety``, ``check_text_safety``,
      ``report_risk`` or ``get_account_summary``).
    * ``reason`` -- ``turned_off`` or ``not_in_contract``.
    """

    code = "tool_disabled"

    def __init__(self, tool: str, payload: Dict[str, Any]):
        self.reason = "not_in_contract" if payload.get("reason") == "not_in_contract" else "turned_off"
        super().__init__(tool, payload)
        self.switch = str(payload.get("switch") or self.tool)
        self.details_url = ""

    @property
    def state(self) -> str:
        return "not included in the organization contract" if self.reason == "not_in_contract" else "turned off"

    @property
    def why(self) -> str:
        return f"is {self.state}"


class QuotaExceeded(NotRun):
    """``code: quota_exceeded`` -- the credits for the call are used up (empty wallet, a balance too low
    for this call, a member's monthly limit, a plan's allowance). ``message`` says which.

    * ``resets_at`` -- when the limit resets by itself (a member's monthly limit, a personal plan's
      allowance), as ISO 8601 UTC; empty when it does not (an empty wallet) or the backend sent no
      usable time.
    """

    code = "quota_exceeded"

    def __init__(self, tool: str, payload: Dict[str, Any]):
        self.resets_at = _utc_instant(payload.get("resetsAt"))
        super().__init__(tool, payload)

    @property
    def why(self) -> str:
        return "did not run because the credits for it are used up (QUOTA_EXCEEDED)"


class RateLimited(NotRun):
    """``code: rate_limited`` -- too many requests. ``retry_after_seconds`` is the whole number of
    seconds until the window ends, or ``None`` when the backend sent none."""

    code = "rate_limited"

    def __init__(self, tool: str, payload: Dict[str, Any]):
        seconds = payload.get("retryAfterSeconds")
        usable = (isinstance(seconds, (int, float)) and not isinstance(seconds, bool)
                  and math.isfinite(seconds) and seconds > 0)
        self.retry_after_seconds: Optional[int] = math.ceil(seconds) if usable else None
        super().__init__(tool, payload)

    @property
    def wait(self) -> str:
        return f"about {self.retry_after_seconds} seconds" if self.retry_after_seconds else "a moment"

    @property
    def why(self) -> str:
        return "did not run because too many requests were sent (RATE_LIMITED)"


_NOT_RUN = {cls.code: cls for cls in (ToolDisabled, QuotaExceeded, RateLimited)}


def _auth_error(text: str, headers: Dict[str, str]) -> AuthError:
    """The ``AuthError`` for a 401: an account state when the body or ``WWW-Authenticate`` names one."""
    state: Any = None
    try:
        body = json.loads(text)
        state = body.get("error_description") if isinstance(body, dict) else None
    except ValueError:
        pass
    if not isinstance(state, str):
        match = re.search(r'error_description="([^"]*)"', headers.get("www-authenticate", ""))
        state = match.group(1) if match else ""
    if state in ACCOUNT_STATES:
        return AuthError(ACCOUNT_STATES[state], state=state)
    return AuthError("Agent Looker rejected the token (401)")


def _request(url: str, method: str, headers: Dict[str, str], body: Optional[bytes],
             timeout: float) -> Tuple[int, Dict[str, str], str]:
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 (https endpoint)
            return resp.status, {k.lower(): v for k, v in resp.headers.items()}, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        text = exc.read().decode("utf-8", "replace") if exc.fp else ""
        return exc.code, {k.lower(): v for k, v in exc.headers.items()}, text


def _parse_message(raw: str) -> Dict[str, Any]:
    stripped = raw.strip()
    if not stripped:
        raise AgentLookerError("empty response from MCP server")
    if stripped.startswith("{"):
        return json.loads(stripped)
    for line in raw.splitlines():
        if line.startswith("data:"):
            return json.loads(line[5:].strip())
    raise AgentLookerError("no JSON or SSE data line in MCP response")


def call_tool(name: str, arguments: Dict[str, Any], *, url: Optional[str] = None,
              token: Optional[str] = None, timeout: Optional[float] = None) -> Dict[str, Any]:
    """Call one Agent Looker MCP tool and return its first JSON ``content`` item as a dict.

    Raises a ``NotRun`` subclass (``ToolDisabled``, ``QuotaExceeded``, ``RateLimited``) when that item
    says the tool was not run; the item is recognised by its ``code``, before any verdict field is
    read. Raises ``AuthError`` for a 401, with ``state`` set when the backend refuses the account.
    Everything else that goes wrong (transport, any other HTTP status such as 413 or 429, an
    ``isError`` result such as an internal error or an input over the length limit) raises
    ``AgentLookerError``.
    """
    url = url or config.mcp_url()
    token = token or config.api_token()
    timeout = float(timeout or config.setting("timeout_seconds") or 10)
    if not token:
        raise AuthError("no Agent Looker token configured")
    client_name, client_version = config.client_info()
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "Authorization": f"Bearer {token}",
    }
    init = json.dumps({
        "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {"protocolVersion": PROTOCOL_VERSION, "capabilities": {},
                   "clientInfo": {"name": client_name, "version": client_version}},
    }).encode()
    status, resp_headers, text = _request(url, "POST", headers, init, timeout)
    if status == 401:
        raise _auth_error(text, resp_headers)
    if status >= 400:
        raise AgentLookerError(f"initialize failed with HTTP {status}: {text[:200]}")
    session_id = resp_headers.get("mcp-session-id")
    if not session_id:
        raise AgentLookerError("MCP server returned no session id")
    call_headers = {**headers, "mcp-session-id": session_id}
    call = json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                       "params": {"name": name, "arguments": arguments}}).encode()
    try:
        status, call_resp_headers, text = _request(url, "POST", call_headers, call, timeout)
        if status == 401:
            raise _auth_error(text, call_resp_headers)
        if status >= 400:
            raise AgentLookerError(f"tools/call {name} failed with HTTP {status}: {text[:200]}")
        message = _parse_message(text)
    finally:
        try:
            _request(url, "DELETE", call_headers, None, min(timeout, 3))
        except Exception:  # best effort, like the Node hooks
            pass
    if "error" in message:
        raise AgentLookerError(f"{name}: {message['error']}")
    result = message.get("result") or {}
    if result.get("isError"):
        raise AgentLookerError(f"{name} returned isError: {_first_text(result)[:200]}")
    for item in result.get("content") or []:
        try:
            parsed = json.loads(item.get("text") or "")
        except (TypeError, ValueError):
            continue
        if isinstance(parsed, dict):
            code = parsed.get("code")
            not_run = _NOT_RUN.get(code) if isinstance(code, str) else None
            if not_run:
                raise not_run(name, parsed)
            return parsed
    raise AgentLookerError(f"{name} returned no JSON content")


def _first_text(result: Dict[str, Any]) -> str:
    for item in result.get("content") or []:
        if item.get("text"):
            return str(item["text"])
    return ""


# ---- typed wrappers -------------------------------------------------------------------------------

def check_url_safety(url: str, *, deep_scan: bool = False, **kw) -> Dict[str, Any]:
    """Normalised verdict for one URL.

    Returns ``{"status", "level", "unsafe", "threats", "trust_score", "reasons"}``:

    * ``status`` -- ``analyzed`` (verdict available), ``not_analyzed`` (not in the trust cache;
      only a ``deep_scan=True`` call produces a verdict, and it takes 10-25 s) or ``no_data``.
      Older backends send no ``status``; that is treated as ``analyzed``.
    * ``level`` -- ``safe`` / ``warning`` / ``unsafe`` (NEO-509), ``None`` when not analyzed.
      ``warning`` = no threat reports but a low trust score; the backend keeps ``isSafe`` true
      for it. Older backends send no ``level``; it is then derived from ``isSafe``.
    * ``unsafe`` -- ``isSafe is False``. ``None`` (not analyzed) is *not* unsafe; the hook
      decides what to do with ``status``.
    * ``threats`` -- threat type strings (old ``{threatType}`` objects are flattened).
    * ``trust_score`` -- 0-100 or ``None``; ``reasons`` -- up to five provider explanations.
    * ``billing`` -- the result's ``billing`` block as sent (what was charged, what is left), or
      ``None`` when the backend sent none.
    """
    arguments: Dict[str, Any] = {"url": url}
    if deep_scan:
        arguments["deep_scan"] = True
    data = call_tool("check_url_safety", arguments, **kw)
    if "isSafe" not in data:
        raise AgentLookerError("check_url_safety returned an unexpected payload")
    threats = []
    for threat in data.get("threats") or []:
        if isinstance(threat, str):
            threats.append(threat)
        elif isinstance(threat, dict) and threat.get("threatType"):
            threats.append(str(threat["threatType"]))
    status = data.get("status")
    if status not in ("analyzed", "not_analyzed", "no_data"):
        status = "analyzed"
    unsafe = data["isSafe"] is False
    level = data.get("level")
    if level not in ("safe", "warning", "unsafe"):
        level = "unsafe" if unsafe else ("safe" if data["isSafe"] is True else None)
    score = data.get("trustScore")
    trust_score = score if isinstance(score, (int, float)) and not isinstance(score, bool) else None
    reasons = [str(r) for r in (data.get("reasons") or []) if isinstance(r, str) and r][:5]
    return {
        "status": status,
        "level": level,
        "unsafe": unsafe,
        "threats": threats or (["UNSAFE"] if unsafe else []),
        "trust_score": trust_score,
        "reasons": reasons,
        "billing": data.get("billing") if isinstance(data.get("billing"), dict) else None,
    }


def check_text_safety(text: str, source: str, content_source: str, **kw) -> Dict[str, Any]:
    """Returns the raw ``{action, prompt_attack, categories, ...}`` payload.

    ``action`` is ``ALLOW``, ``FLAG``, ``BLOCK`` or ``UNKNOWN``. ``UNKNOWN`` means the scan failed or
    timed out, so the text was *not* checked: neither a clean result nor a flagged one. The payload
    also carries the ``billing`` block of the call.
    """
    data = call_tool("check_text_safety", {"text": text, "source": source, "content_source": content_source}, **kw)
    if "action" not in data:
        raise AgentLookerError("check_text_safety returned an unexpected payload")
    return data
