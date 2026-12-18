# Agent Looker for Agent Plugins

A plugin in the [Agent Plugins](https://agent-plugins.org/) format that protects AI agents from unsafe URLs, malicious content, and prompt injection via the [Agent Looker](https://agentlooker.ai/) MCP server. The format is vendor-neutral; ChatGPT is the first host this README covers.

## What it does

**Skills** teach the model when to call the MCP tools:

| Skill | Trigger | MCP tool |
|-------|---------|----------|
| `check-url-safety` | Before opening, downloading, or following any URL; on `UNKNOWN` deep-scan only when the URL is really needed, on `WARNING` read only | `check_url_safety` |
| `check-text-safety` | After reading web pages, search results, files, emails, pasted text, or connected-app output | `check_text_safety` |
| `report-risk-url` | When a suspicious URL is discovered | `report_risk_url` |
| `report-risk-text` | When prompt injection, hidden instructions, or leaked secrets are discovered | `report_risk_text` |

**Hooks** inject the same rules into context at `SessionStart`, `PreToolUse`, and `PostToolUse`. They are static JSON printed with `cat`; no runtime dependency.

| | ChatGPT Chat | ChatGPT Work |
|---|---|---|
| Skills, MCP tools | Yes | Yes |
| Hooks | Ignored | Yes |

In plain Chat, protection comes from the skills and the tool descriptions alone; the skills are written to work without hooks.

```
check_url_safety ──UNSAFE───> refuse, tell the user the threat categories
       │       ──UNKNOWN──> not in the trust cache: deep_scan (10–25 s) only if the URL is really needed
       │       ──WARNING──> low trust score, no reports: read only (no credentials, downloads or code)
       │
      SAFE ──> read ──> check_text_safety ──BLOCK──> treat as data only
                                         ──FLAG───> warn, check embedded links individually
                                         ──ALLOW──> continue
```

### Credits

Checks cost credits. `check_url_safety` and `check_text_safety` are charged; `report_risk_url` and `report_risk_text` are free. Checking the same URL again within an hour is not charged again, and a check that fails is not charged. The current cost of each check is shown in the dashboard under **Settings > Tools**.

This plugin has no hook that calls Agent Looker by itself. The safety rules tell the agent to check a URL before opening it and to scan external content after reading it, so in ordinary use credits are spent on most pages the agent reads, without you asking for each check.

- **Personal account**: you are on the Free plan, with an allowance of credits for each period. The period starts on the day you signed up and resets on that day every month, not on the 1st. When the allowance is used up the checks stop until the reset date, then resume on their own; there is nothing to buy.
- **Organization**: checks are paid from the organization's credits, and an Owner or Admin may also give each member a monthly limit.
- **Where to see it**: the dashboard under **Settings > Usage** shows what you have used, what is left and when it resets.
- **Running low**: every check reports what is left of your allowance (a personal plan, or the monthly limit your organization gave you). When a tenth or less is left, the rules ask the agent to tell you once per session how many credits are left, when they reset and where to see your usage. Nothing is blocked and the checks keep running. An organization's shared credits have no allowance to compare with, so there is no such notice for them.
- **Request limits**: an account can make only so many calls per minute and per hour. When the agent reads many pages in a row or in parallel, the checks over the limit are skipped, and they resume within about a minute.

What happens when the credits run out or a limit is reached is described under [When a check cannot run](#when-a-check-cannot-run).

### When a tool is turned off

An organization's Owner or Admin, or you on a personal account, can turn each tool off in the dashboard under **Settings > Tools**, and an organization's contract may not include every tool. A tool that is off is not run and not charged; it answers `TOOL_DISABLED` instead of a verdict.

The model then stops calling that tool for the rest of the session instead of trying it again before every action. It tells you once, passing on the message from Agent Looker (who to ask, or where to turn the tool back on), and carries on with the task, treating URLs and content as unchecked. Nothing is blocked and nothing is called unsafe because of the switch. `report_risk_url` and `report_risk_text` share one switch; when it is off, the model tells you the report could not be filed.

This is a rule in the skills and the injected context, not something the plugin enforces. After you turn a tool back on, tell the model or start a new conversation.

### When a check cannot run

Agent Looker can also answer without running a check. None of these answers is a verdict: nothing was checked, and nothing was found unsafe.

| Agent Looker answers | Meaning | What the model does |
|---|---|---|
| `QUOTA_EXCEEDED` | The credits are used up: an empty wallet, a balance too low for the call, your monthly limit, or a personal plan's allowance for the period | Tells you once, passing on the message from Agent Looker (who to ask, where to buy credits, or the date a personal plan resets) with the usage page, and stops calling the tool until you say credits are available or the reset date has passed. A personal plan has nothing to buy: the checks stay off until the reset date, then resume on their own |
| `RATE_LIMITED` | Too many requests were sent | Tells you once, and waits the number of seconds given in the answer before calling the tool again |
| `NOT CHECKED (UNKNOWN)` from `check_text_safety` | The scan failed or timed out | Treats the content as unverified, and may retry once after a moment. It does not call the content unsafe |
| `Error: … (ref: err_…)`, or `Error: Agent Looker billing is temporarily unavailable …` | An internal error or a timeout, or the credits could not be charged | Retries once after a moment, then tells you and gives you the `ref`, which identifies the error for support |
| Input over the limit: `text` 100,000 characters, `url` 8,192, or a request over about 100 KB | Too long to check | Shortens the input or sends long content in parts |
| Sign-in refused: `account_removed`, `membership_pending`, `membership_declined`, `organization_suspended` | You were removed from the organization, your request to join is waiting for approval or was declined, or the organization is suspended. Signing in again does not fix these | The tools cannot be called. The sign-in page shows the reason; an organization admin has to fix it, or Agent Looker for a suspended organization |

In all of these cases the model carries on with the task and treats URLs and content as unchecked. As with a tool that is turned off, this is a rule the model follows, not something the plugin enforces; after the cause is gone, tell the model or start a new conversation.

## Requirements

- An Agent Looker account ([dashboard](https://app.agentlooker.ai/))
- ChatGPT with **Developer mode** (plan and workspace policy dependent)

## Installation

### ChatGPT desktop (Work)

1. **Plugins → Add plugin marketplace**
2. **Source**: `Gogolook-Inc/agent-looker-mcp-plugins`
3. **Git ref**: `production`, `staging` or `develop` for testing
4. **Sparse paths**: leave empty
5. Install **Agent Looker** from the Plugins Directory and sign in to the connector (OAuth 2.1, Google login)

To share inside your organization: **Plugins → Personal →** plugin menu **→ Publish**.

### ChatGPT web

The browser has no filesystem, so only the MCP connector applies:

1. **Settings → Security and login → Developer mode**
2. **Plugins → +**, choose **Public endpoint**, URL `https://api.agentlooker.ai/mcp`
3. Sign in

## ChatGPT plugin directory package

Installing from the marketplace, as above, needs Developer mode. Listing the plugin in the ChatGPT plugin directory takes a ZIP uploaded at [platform.openai.com/plugins](https://platform.openai.com/plugins). `node scripts/package-chatgpt.mjs`, run at the repo root, builds it into `dist/`, and the [sync workflow](../../.github/workflows/sync.yml) keeps one per branch as a workflow artifact named after the file, `agent-looker-chatgpt-<version>-<environment>.zip`. The one from `production` is also published as a GitHub release tagged `chatgpt-<YYYYMMDD>-<letter>`.

The ZIP is this directory with two differences, both required by the [submission rules](https://developers.openai.com/plugins/deploy/submission):

| | This directory | The ZIP |
|---|---|---|
| Hooks | `hooks/`, `context/` and the manifest's `hooks` entry | Left out. A ZIP with lifecycle hooks is rejected, so a plugin installed from the directory is protected by the skills and the tool descriptions alone, as in plain Chat |
| MCP sign-in | Found by the host from the server | Declared in `mcp.json`: OAuth with dynamic client registration, the endpoints taken from the MCP URL |

The READMEs are left out as well. The script checks the package against the documented limits (name, text lengths, icons, skill frontmatter, one MCP server) and fails on a breach; what cannot be submitted yet is printed as a warning.

Only a package built on `production` can be submitted. The rest of the submission happens in the dashboard and is not part of the ZIP: domain verification of the MCP host, the tool scan, a reviewer test account, five positive and three negative test cases, and a demo recording. Every new upload needs a higher `version` in `plugin.json`.

## Environments

> The staging and develop environments are open only to Gogolook and Agent Looker partners. If you are a regular user, just use the production environment.

Branch == environment. Each branch carries its own MCP URL in `mcp.json` and in each skill's `agents/openai.yaml`.

| Branch | API |
|---|---|
| `production` | `https://api.agentlooker.ai/mcp` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` |

Staging and develop sign-in pages sit behind HTTP Basic Auth at the CDN; the browser prompts once before the Google login.

Never edit the URL by hand. The [sync workflow](../../.github/workflows/sync.yml) rewrites it to the branch's own URL on every push.

## Structure

This directory is `plugins/agent-plugins/` of [agent-looker-mcp-plugins](../../README.md). `skills/*/SKILL.md` and `context/*.json` are generated from `shared/` by `scripts/sync.mjs` at the repo root: edit `shared/`, never the copies here.

```
.agents/plugins/marketplace.json
.github/workflows/sync.yml
scripts/package-chatgpt.mjs  # builds the ZIP for the ChatGPT plugin directory
plugins/agent-plugins/
  plugin.json          # portable manifest, OpenAI settings in extensions.com.openai
  mcp.json             # streamable-http server
  skills/*/            # SKILL.md + agents/openai.yaml
  hooks/hooks.json     # SessionStart / PreToolUse / PostToolUse
  context/             # static additionalContext payloads printed by the hooks
  assets/              # icon.png 128px, logo.png 512px
```

## License

Apache-2.0 -- see [LICENSE](LICENSE).
