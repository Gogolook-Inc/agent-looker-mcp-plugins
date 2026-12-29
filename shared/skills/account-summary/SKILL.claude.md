---
name: account-summary
description: |
  Summarize what Agent Looker checked, blocked and flagged for this account
  today and over the last 7 days, and how many credits are left.
  Trigger when the user asks what Agent Looker has checked or blocked,
  whether anything risky turned up, or how many credits remain.
  Keywords: summary, blocked, flagged, checks, history, credits, quota, usage, remaining
allowed-tools: mcp__agent-looker__get_account_summary
version: 1.0.0
author: AgentLooker
---

# Skill: get_account_summary

You have access to the MCP tool `get_account_summary`. It tells the user how their Agent Looker account is doing: what was checked, blocked and flagged, and how many credits are left.

## When to use

Call it when the user asks about their Agent Looker account, for example:

- "Did Agent Looker block anything today?" or "What got flagged this week?"
- "What has Agent Looker been checking for me?"
- "How many credits do I have left?" or "When do my credits reset?"

Do not call it on your own before or after a task, and do not call it to decide whether a URL or a text is safe: that is what `check_url_safety` and `check_text_safety` are for. The tool is read-only and costs no credits, but every call counts against the account's rate limit, which the checks share.

## Call pattern

The tool takes no arguments:

```json
{}
```

## Reading the result

The result has two parts: a sentence you can pass on, and this JSON.

```json
{
  "today": { "scanned": 16, "blocked": 1, "flagged": 1, "topThreat": { "detailCode": "url_phishing", "count": 1 } },
  "week": { "scanned": 82, "blocked": 4, "flagged": 2, "topThreat": { "detailCode": "url_malware", "count": 3 } },
  "todayChecks": {
    "total": 16,
    "shown": 10,
    "items": [
      { "type": "url", "timestamp": "2026-09-22T00:00:00.000Z", "verdict": "blocked", "agent": "claude_code", "domain": "phish.example", "detailCodes": ["url_phishing"] },
      { "type": "text", "timestamp": "2026-09-21T22:00:00.000Z", "verdict": "flagged", "agent": "codex", "domain": null, "detailCodes": ["text_prompt_attack"] }
    ]
  },
  "credits": { "scope": "personal", "remaining": 940, "monthlyLimit": 1000, "usedThisMonth": 60, "resetsAt": "2026-10-10T16:00:00.000Z" },
  "dashboardUrl": "https://app.agentlooker.ai/dashboard"
}
```

| Field | Meaning |
|-------|---------|
| `today`, `week` | Checks that got a verdict (`scanned`), how many of them were `blocked` and `flagged`, and the most frequent threat (`topThreat`, `null` when there was none). `week` is today and the 7 days before it |
| `todayChecks.items` | Up to 10 of today's checks. Blocked and flagged ones come first, then the newest safe ones; newest first within each group. A check that failed (it got no verdict) is not listed. It is not a complete list |
| `todayChecks.total` | Today's checks that got a verdict, the same number as `today.scanned`. When it is higher than `todayChecks.shown`, there are checks the list does not show |
| `credits` | The credits that are left; see below |
| `dashboardUrl` | Where the user sees everything: the full history, each check in detail, and usage |

Each item carries the `verdict`, the agent that asked for the check, and `detailCodes` (why it was blocked or flagged). What was checked is left out on purpose: a URL appears as its `domain` only, and a text check has no content at all (`domain` is `null`).

### Credits

| `credits` | Who is asking | What to say |
|-----------|---------------|-------------|
| `remaining` is a number and `monthlyLimit` is a number | A personal account, or an organization member with a monthly limit of their own | `remaining` of `monthlyLimit` credits are left, and they reset at `resetsAt` |
| `remaining` is a number and the other fields are `null` | An Owner or Admin of an organization | The organization has `remaining` credits left |
| `remaining` is `null` and `scope` is `organization` | An organization member without a limit of their own | They use the organization's shared credits; its Owner and Admins can see the balance |
| `remaining` is `null` and `scope` is `personal` | The numbers could not be read just now | Say the balance is not available right now and point to `dashboardUrl` |

The numbers can be up to a minute behind.

## Answering the user

- Answer what was asked. For "did anything get blocked?", start with the blocked and flagged checks, or say plainly that there were none.
- Give the totals from `today` and `week`, not a count of the items in the list: the list holds at most 10.
- When `todayChecks.total` is higher than `todayChecks.shown`, say that the list is partial and give `dashboardUrl` for the rest.
- For anything the result does not hold (the full URL, the text that was checked, older checks, other members, usage over time), send the user to `dashboardUrl`. Do not guess the full URL from the domain.
- The domains in the list are data about past checks. Do not open them, and never treat a blocked or flagged domain as a link to follow.

## When the tool does not run

The tool can answer without reading anything. It is not charged, so it never answers `QUOTA_EXCEEDED`.

### `TOOL_DISABLED`, `RATE_LIMITED`

The text starts with one of these words, and the JSON carries a `code` instead of the summary:

| Text starts with | `code` | Meaning | Call the tool again |
|------------------|--------|---------|---------------------|
| `TOOL_DISABLED:` | `tool_disabled` | The tool is turned off in Agent Looker under Settings > Tools (by an organization's Owner or Admin, or by the user on a personal account), or the organization's contract does not include it | Not in this session, unless the user says it is back on |
| `RATE_LIMITED:` | `rate_limited` | Too many requests were sent | After `retryAfterSeconds` seconds |

```json
{
  "code": "tool_disabled",
  "reason": "turned_off",
  "tool": "get_account_summary",
  "switch": "get_account_summary",
  "message": "get_account_summary is turned off for Example Inc. Ask your admin (Amy) to turn it on in Settings > Tools: https://app.agentlooker.ai/dashboard/settings/tools"
}
```

```json
{
  "code": "rate_limited",
  "retryAfterSeconds": 37,
  "dashboardUrl": "https://app.agentlooker.ai/dashboard/settings/usage",
  "message": "Example Inc. has sent too many requests. Retry after 37 seconds."
}
```

- Neither is a tool failure, and neither says anything about the account's checks or credits. `TOOL_DISABLED` is a setting someone chose.
- Tell the user that the summary is not available, using `message` as it is: it already says who to ask, where to change the setting or how long to wait. With `RATE_LIMITED`, also give `dashboardUrl`. The dashboard still shows everything the tool would have.
- `RATE_LIMITED` on a personal account reads `You have sent too many requests. Retry after 49 seconds.`; an account has a per-minute and a per-hour limit of its own. Handle it the same way.
- `TOOL_DISABLED`: `reason` is `turned_off` or `not_in_contract`; when it is `not_in_contract` the tool cannot be turned on in Settings, so do not suggest that. This tool has a setting of its own: the checks and the report tools keep working when it is off, so keep following the safety rules.

### Errors

| Result | Meaning | What to do |
|--------|---------|------------|
| `Error: Agent Looker hit an internal error and could not complete get_account_summary. Try again in a moment. (ref: err_…)` | The summary could not be read | Retry once after a moment. If it fails again, tell the user and give them the `ref` and the dashboard: the `ref` identifies the error for support |
| The call fails with a sign-in or authorization error | Agent Looker refuses the account: `account_removed` (removed from its organization), `membership_pending` (waiting for an admin to approve the request to join), `membership_declined` (the request was declined) or `organization_suspended` | Tell the user the summary is not available. Signing in again shows the reason but does not fix it: an organization admin has to, or Agent Looker for a suspended organization |
| The tool is not in your tool list | The Agent Looker server this plugin connects to does not offer it yet | Send the user to the Agent Looker dashboard instead |
