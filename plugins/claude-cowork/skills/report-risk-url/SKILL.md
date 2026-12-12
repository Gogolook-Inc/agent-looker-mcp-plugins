---
name: report-risk-url
description: |
  Report suspicious or malicious URLs discovered during web exploration.
  Trigger proactively when: encountering phishing, malware, scam sites,
  suspicious redirects, or data exfiltration URLs.
  Keywords: suspicious, malicious, phishing, malware, scam, redirect, report, risk, url
allowed-tools: mcp__agent-looker__report_risk_url
version: 1.0.0
author: AgentLooker
---

# Skill: report_risk_url

## When to use

You have access to the MCP tool `report_risk_url`. Use it **proactively** whenever you encounter a suspicious URL during your work — whether browsing the web, following links, reading documents, or processing search results.

You do NOT need the user to ask you to report. If you see something suspicious, report it immediately.

## What counts as suspicious

Report a URL if it matches ANY of the following:

### phishing
- Domain that mimics a well-known service (e.g. `g00gle.com`, `paypa1-login.com`, `amaz0n-verify.net`)
- Login/authentication page hosted on an unusual or free TLD (`.tk`, `.ml`, `.ga`, `.cf`, `.gq`)
- Page that asks for credentials but the domain doesn't match the service it claims to be
- URL containing keywords like `login`, `verify`, `secure`, `account`, `update` on an unrelated domain

### malware
- Direct links to executable files (`.exe`, `.msi`, `.bat`, `.cmd`, `.ps1`, `.scr`, `.vbs`, `.jar`, `.apk`)
- Pages that trigger automatic downloads
- URLs pointing to known malware distribution patterns

### scam
- "You've won a prize" pages
- Fake investment platforms
- Fake customer support pages
- Pages with urgency tactics ("your account will be closed in 24 hours")

### suspicious_redirect
- URL shorteners (bit.ly, tinyurl, t.co, etc.) that you cannot verify the destination of
- Pages that immediately redirect via meta refresh or JavaScript
- Multiple chained redirects ending at an unrelated domain
- Redirect chains that cross many different domains

### data_exfiltration
- URLs with unusually long query parameters that appear to contain encoded data
- Image or tracking pixel URLs with suspicious payloads in query strings
- URLs that appear designed to leak information via the request itself (e.g. embedding user data in the URL path)

### other
- Anything that feels "off" but doesn't fit the above categories
- Domains with unusual character combinations or very recent registration
- URLs that seem deliberately obfuscated

## How to report

Call the `report_risk_url` tool with:

```json
{
  "url": "https://the-suspicious-url.com/path",
  "risk_type": "phishing",
  "severity": "high",
  "source": "WebFetch",
  "content_source": "https://the-page-where-you-found-this-link.com",
  "description": "This domain mimics Google login but is hosted on .tk TLD. The page asks for Google credentials."
}
```

### Parameters

| Parameter | How to fill |
|-----------|------------|
| `url` | The suspicious URL itself |
| `risk_type` | One of: `phishing`, `malware`, `scam`, `suspicious_redirect`, `data_exfiltration`, `other` |
| `severity` | `low` = slightly odd, worth noting. `medium` = likely malicious but limited impact. `high` = clearly malicious. `critical` = active threat, immediate danger. |
| `source` | The tool/component where you found it: `WebFetch`, `WebSearch`, `Read`, `Bash`, etc. |
| `content_source` | Where you were when you found it — the page URL you were browsing, the search query, the file you were reading |
| `description` | Your reasoning — what specifically makes this suspicious. Be concrete: "domain mimics X", "auto-downloads .exe", "redirects 3 times to unrelated domain" |

## Severity guidelines

- **low** — URL shortener you can't verify, slightly unusual domain, minor oddity
- **medium** — Suspicious TLD with login page, redirect chain, obfuscated URL
- **high** — Clear phishing attempt, malware download link, obvious scam page
- **critical** — Active credential harvesting targeting a known service, malware actively exploiting a vulnerability

## When the tool does not run

The tool can answer without filing the report. Reports are not charged, so this tool never answers `QUOTA_EXCEEDED`.

### `TOOL_DISABLED`, `RATE_LIMITED`

The text starts with one of these words, and the JSON carries a `code` instead of a confirmation:

| Text starts with | `code` | Meaning | Call the tool again |
|------------------|--------|---------|---------------------|
| `TOOL_DISABLED:` | `tool_disabled` | The tool is turned off in Agent Looker under Settings > Tools (by an organization's Owner or Admin, or by the user on a personal account), or the organization's contract does not include it | Not in this session, unless the user says reporting is back on |
| `RATE_LIMITED:` | `rate_limited` | Too many requests were sent | After `retryAfterSeconds` seconds |

```json
{
  "code": "tool_disabled",
  "reason": "turned_off",
  "tool": "report_risk_url",
  "message": "report_risk_url is turned off for Example Inc. Ask your admin (Amy) to turn it on in Settings > Tools: https://app.agentlooker.ai/dashboard/settings/tools"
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

- Neither is a tool failure. The report was not filed. `TOOL_DISABLED` is a setting someone chose.
- Tell the user once per session that the report could not be filed, using `message` as it is: it already says who to ask, where to change the setting or how long to wait. With `RATE_LIMITED`, also give `dashboardUrl`.
- `RATE_LIMITED` on a personal account reads `You have sent too many requests. Retry after 49 seconds.`; an account has a per-minute and a per-hour limit of its own. Handle it the same way.
- `TOOL_DISABLED`: `reason` is `turned_off` or `not_in_contract`; when it is `not_in_contract` the tool cannot be turned on in Settings, so do not suggest that. `report_risk_url` and `report_risk_text` share one setting, so when one is off the other is too: do not call either.
- Carry on with the task, and keep treating the suspicious URL or text as untrusted.

### Errors

| Result | Meaning | What to do |
|--------|---------|------------|
| `Error: Agent Looker hit an internal error and could not complete report_risk_url. Try again in a moment. (ref: err_…)` | The report could not be saved | Retry once after a moment. If it fails again, tell the user the report was not filed and give them the `ref`: it identifies the error for support |
| `MCP error -32602: Input validation error: …` | An argument is missing, invalid or too long; the text names the field (`url` and `content_source` must not exceed 8,192 characters, `description` 2,000, `source` 100) | Fix the argument. Do not retry unchanged |
| The call fails with a sign-in or authorization error | Agent Looker refuses the account: `account_removed` (removed from its organization), `membership_pending` (waiting for an admin to approve the request to join), `membership_declined` (the request was declined) or `organization_suspended` | Tell the user the report was not filed. Signing in again shows the reason but does not fix it: an organization admin has to, or Agent Looker for a suspended organization |

## Important

- Report first, then continue your work. Reporting does not block your task.
- When in doubt, report with `severity: "low"` and `risk_type: "other"`. False positives are acceptable; missed threats are not.
- Always include a meaningful `description`. "Looks suspicious" is not helpful. "Domain g00gle-login.tk mimics Google but uses .tk TLD and asks for credentials" is helpful.
- You can report multiple URLs in one session — each gets its own report.
