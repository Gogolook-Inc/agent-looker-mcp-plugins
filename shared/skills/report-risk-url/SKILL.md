---
name: report-risk-url
<!-- @only agent-plugins hermes -->
description: Report a suspicious or malicious URL found while browsing, searching, reading documents, or processing content from a connected app. Use proactively, without being asked, for phishing, malware, scam pages, suspicious redirects, or data exfiltration links.
<!-- @end -->
<!-- @only chatgpt -->
description: Report a suspicious or malicious URL found while browsing, searching, reading documents, or processing content from a connected app. Use during any task when you come across phishing, malware, scam pages, suspicious redirects, or data exfiltration links, and tell the user that you reported it.
<!-- @end -->
---

# Report Risk URL

Call the `report_risk_url` tool from the Agent Looker MCP server whenever you encounter a suspicious URL during normal work. Do not wait for the user to ask. Reporting helps the user's team see what their assistants are running into.
<!-- @only chatgpt -->
Tell the user in your answer which URL you reported and why.
<!-- @end -->

Typical cases:

- Phishing or brand-impersonation domains (misspelled or look-alike names)
- Malware or unwanted-software download links
- Scam pages that use urgency, fake support, or fake prizes
- Suspicious redirect chains or shortened links with unclear destinations
- Links that appear designed to send data somewhere, such as URLs with encoded payloads in the query string

## Call pattern

```json
{
  "url": "https://suspicious.example/path",
  "risk_type": "phishing",
  "severity": "high",
  "source": "web_browse",
  "content_source": "https://page-where-it-was-found.example",
  "description": "Domain mimics a known brand and asks for credentials."
}
```

## Risk types

Use one of: `phishing`, `malware`, `scam`, `suspicious_redirect`, `data_exfiltration`, `other`.

## Severity

Use one of: `low`, `medium`, `high`, `critical`.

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

## Notes

- Keep the description concrete. State what makes the URL suspicious.
- Reporting does not block the rest of the task. File the report, tell the user briefly, then continue safely.
- If the tool says the URL was already reported recently, that is fine; move on.
