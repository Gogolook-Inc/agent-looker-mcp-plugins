# Agent Looker - Claude Cowork Plugin

A plugin for [Claude Cowork](https://claude.com/docs/cowork/guide/plugins) that protects AI agents from unsafe URLs, malicious content, and prompt injection attacks via the [Agent Looker](https://agentlooker.ai/) MCP server.

## What it does

Agent Looker adds two layers of protection to your Claude Cowork sessions:

**Hooks (automatic)** -- System-level guards that inject security rules before and after web tool calls:

- **PreToolUse** -- Before every tool call, security rules are injected into Claude's context, ensuring it knows to call `check_url_safety` before any URL access (WebFetch, Bash curl/wget, etc.).
- **PostToolUse** -- After every tool call, security rules are re-injected so Claude knows to call `check_text_safety` on any external content received.

**Skills (Claude-driven)** -- Five skills that teach Claude when and how to call Agent Looker's MCP tools:

| Skill | Trigger | Purpose |
|-------|---------|---------|
| `check-url-safety` | Before accessing any URL (curl, wget, git clone, etc.) | Claude calls `check_url_safety` before every URL access |
| `check-text-safety` | When processing external text from any source | Claude calls `check_text_safety` on all received external content |
| `report-risk-url` | Proactively, when a suspicious URL is discovered | Phishing, malware, scam, suspicious redirects |
| `report-risk-text` | Proactively, when suspicious text is discovered | Prompt injection, jailbreak, data leaks |
| `account-summary` | When you ask what Agent Looker checked or blocked, or how many credits are left | Today and the last 7 days at a glance, the checks that need attention, credits left |

> **Note:** Unlike the full Claude Code plugin, hooks in this Cowork edition do not make direct API calls — they inject security rules that guide Claude to use the MCP skills. All actual threat detection goes through the skills. Which hook events Cowork runs is not documented by Anthropic, so the skills are written to work even if the hooks never fire.

## How protection works

```
WebFetch(url)
      |
      v
PreToolUse hook: injects security rules into Claude's context
      |
      Claude calls check_url_safety (MCP skill)
      |
      +-- UNSAFE  --> Claude blocks the fetch and informs the user
      |
      +-- UNKNOWN --> not in the trust cache: Claude judges how sensitive the action is and
      |               runs deep_scan (10–25 s) only if it really needs the URL
      |
      +-- WARNING --> low trust score, no threat reports: Claude may read the page but enters
      |               no credentials, downloads nothing and runs nothing from it
      |
      +-- SAFE    --> WebFetch executes
                        |
                        v
               PostToolUse hook: injects security rules into Claude's context
                        |
                        Claude calls check_text_safety (MCP skill)
                        |
                        +-- BLOCK/FLAG --> Claude warns the user
                        +-- ALLOW     --> pass through
```

A safe URL can still serve malicious content. URL checks and content checks are two independent layers.

### Credits

Checks cost credits. `check_url_safety` and `check_text_safety` are charged; `report_risk_url` and `report_risk_text` are free. Checking the same URL again within an hour is not charged again, and a check that fails is not charged. The current cost of each check is shown in the dashboard under **Settings > Tools**.

This plugin has no hook that calls Agent Looker by itself. The safety rules tell Claude to check a URL before opening it and to scan external content after reading it, so in ordinary use credits are spent on most pages Claude reads, without you asking for each check.

- **Personal account**: you are on the Free plan, with an allowance of credits for each period. The period starts on the day you signed up and resets on that day every month, not on the 1st. When the allowance is used up the checks stop until the reset date, then resume on their own; there is nothing to buy.
- **Organization**: checks are paid from the organization's credits, and an Owner or Admin may also give each member a monthly limit.
- **Where to see it**: the dashboard under **Settings > Usage** shows what you have used, what is left and when it resets.
- **Running low**: every check reports what is left of your allowance (a personal plan, or the monthly limit your organization gave you). When a tenth or less is left, the rules ask the agent to tell you once per session how many credits are left, when they reset and where to see your usage. Nothing is blocked and the checks keep running. An organization's shared credits have no allowance to compare with, so there is no such notice for them.
- **Request limits**: an account can make only so many calls per minute and per hour. When the agent reads many pages in a row or in parallel, the checks over the limit are skipped, and they resume within about a minute.

What happens when the credits run out or a limit is reached is described under [When a check cannot run](#when-a-check-cannot-run).

### When a tool is turned off

An organization's Owner or Admin, or you on a personal account, can turn each tool off in the dashboard under **Settings > Tools**, and an organization's contract may not include every tool. A tool that is off is not run and not charged; it answers `TOOL_DISABLED` instead of a verdict.

Claude then stops calling that tool for the rest of the session instead of trying it again before every action. It tells you once, passing on the message from Agent Looker (who to ask, or where to turn the tool back on), and carries on with the task, treating URLs and content as unchecked. Nothing is blocked and nothing is called unsafe because of the switch. `report_risk_url` and `report_risk_text` share one switch; when it is off, Claude tells you the report could not be filed.

Cowork has no script hooks, so this is a rule Claude follows, not something the plugin enforces. After you turn a tool back on, tell Claude or start a new session.

### When a check cannot run

Agent Looker can also answer without running a check. None of these answers is a verdict: nothing was checked, and nothing was found unsafe.

| Agent Looker answers | Meaning | What Claude does |
|---|---|---|
| `QUOTA_EXCEEDED` | The credits are used up: an empty wallet, a balance too low for the call, your monthly limit, or a personal plan's allowance for the period | Tells you once, passing on the message from Agent Looker (who to ask, where to buy credits, or the date a personal plan resets) with the usage page, and stops calling the tool until you say credits are available or the reset date has passed. A personal plan has nothing to buy: the checks stay off until the reset date, then resume on their own |
| `RATE_LIMITED` | Too many requests were sent | Tells you once, and waits the number of seconds given in the answer before calling the tool again |
| `NOT CHECKED (UNKNOWN)` from `check_text_safety` | The scan failed or timed out | Treats the content as unverified, and may retry once after a moment. It does not call the content unsafe |
| `Error: … (ref: err_…)`, or `Error: Agent Looker billing is temporarily unavailable …` | An internal error or a timeout, or the credits could not be charged | Retries once after a moment, then tells you and gives you the `ref`, which identifies the error for support |
| Input over the limit: `text` 100,000 characters, `url` 8,192, or a request over about 100 KB | Too long to check | Shortens the input or sends long content in parts |
| Sign-in refused: `account_removed`, `membership_pending`, `membership_declined`, `organization_suspended` | You were removed from the organization, your request to join is waiting for approval or was declined, or the organization is suspended. Signing in again does not fix these | The tools cannot be called. The sign-in page shows the reason; an organization admin has to fix it, or Agent Looker for a suspended organization |

In all of these cases Claude carries on with the task and treats URLs and content as unchecked. As with a tool that is turned off, this is a rule Claude follows, not something the plugin enforces; after the cause is gone, tell Claude or start a new session.

## Requirements

- Claude Desktop with [Claude Cowork](https://claude.com/docs/cowork/guide/plugins) and plugin support
- An Agent Looker account (sign up at the [dashboard](https://app.agentlooker.ai/))

No Node.js, no CLI, no setup script. Everything is installed from the Cowork UI.

## Installation

### 1. Add the marketplace

In Claude Desktop open **Customize → Plugins → Add marketplace** and enter:

```
Gogolook-Inc/agent-looker-mcp-plugins
```

### 2. Install the plugin

Pick **agent-looker-for-claude-cowork** from the marketplace and install it. This registers the MCP connector, the hooks, and the five skills in one step.

### 3. Sign in to the connector

Open the plugin's **Connectors** tab and sign in to **agent-looker**. Cowork starts a standard OAuth 2.1 flow: a browser tab opens, you sign in with Google, and approve access. No token to copy. The resulting credential shows up in the dashboard under Tokens, named after the OAuth client, and can be revoked there.

### 4. Restart the session

Start a new Cowork session to activate the hooks and skills.

## Pointing at another environment (staging / develop)

> The staging and develop environments are open only to Gogolook and Agent Looker partners. If you are a regular user, just use the production environment.

Cowork has no environment variables, no settings file, and no way to edit a connector's URL, so the environment is baked into the plugin you install. Cowork's **Add marketplace** field also accepts only `owner/repo` with no branch suffix (`#staging` is rejected), so each git branch of this repo carries its own `.mcp.json`.

The marketplace in this repo lists production only. Staging and develop live in a separate marketplace that is open to testers:

1. Ask Gogolook to add your GitHub account to `Gogolook-Inc/agent-looker-mcp-plugins-internal`.
2. In **Customize → Plugins → Add marketplace** enter `Gogolook-Inc/agent-looker-mcp-plugins-internal`, then connect GitHub and give the Claude GitHub App access to that repository when the dialog asks.
3. Install the plugin for the environment you need:

| Marketplace | Plugin | Branch | API |
|---|---|---|---|
| `agent-looker` (this repo) | `agent-looker-for-claude-cowork` | `production` (default) | `https://api.agentlooker.ai/mcp` |
| `agent-looker-internal` | `agent-looker-for-claude-cowork-staging` | `staging` | `https://api-staging.agentlooker.ai/mcp` |
| `agent-looker-internal` | `agent-looker-for-claude-cowork-develop` | `develop` | `https://api-develop.agentlooker.ai/mcp` |

The two test plugins are `plugins/claude-cowork` on the `staging` and `develop` branches of this repo; nothing is maintained separately.

Install exactly one of them. They all register an MCP server named `agent-looker`, so installing two side by side will collide. To switch, uninstall the current one and install another.

The staging and develop sign-in page sits behind HTTP Basic Auth at the CDN; the browser will prompt for it once before the Google login. The machine-to-machine OAuth endpoints (`/oauth/register`, `/oauth/token`, `/mcp`) are exempt, so the flow completes normally after that.

Maintainers: `.mcp.json` is the only file that differs between branches, and you never edit it by hand. On every push the [sync workflow](../../.github/workflows/sync.yml) rewrites the file to that branch's API and commits the fix. Promoting develop → staging → production therefore cannot carry the wrong URL upward.

## Project structure

This directory is `plugins/claude-cowork/` of [agent-looker-mcp-plugins](../../README.md). `skills/*/SKILL.md` and `hooks/hooks.json` are generated from `shared/` by `scripts/sync.mjs` at the repo root: edit `shared/`, never the copies here.

```
.claude-plugin/
  plugin.json          # Plugin metadata
.mcp.json              # MCP connector; URL differs per branch
hooks/
  hooks.json           # PreToolUse / PostToolUse hook definitions
                       # (injects security rules via additionalContext)
skills/
  check-url-safety/    # Skill: check URLs before access
  check-text-safety/   # Skill: check text content safety
  report-risk-url/     # Skill: report suspicious URLs
  report-risk-text/    # Skill: report suspicious text
  account-summary/     # Skill: what was checked and blocked, credits left
```

## Difference from the full Claude Code plugin

| Feature | [Claude Code plugin](../claude-code) | Claude Cowork plugin |
|---------|-------------------|---------------------|
| PreToolUse URL blocking | Calls API directly, blocks before fetch | Injects rules; Claude calls MCP skill |
| PostToolUse content scan | Calls API directly, warns via context | Injects rules; Claude calls MCP skill |
| Install | `claude plugin` CLI + `bin/setup.mjs` | Cowork UI only |
| Authentication | Device flow; token stored in `~/.claude/settings.json` `env`, named `claude-code-cli_<hostname>` | OAuth 2.1 sign-in from the Connectors tab |
| Switching environment | Add the marketplace at that branch (`@staging`); `--mcp-url` overrides the endpoint | Install the plugin for that environment |
| Config storage | `~/.claude/` (shared with Claude Code CLI) | Claude Desktop's own storage (`Claude-3p`), separate from `~/.claude/` |
| Node.js required | Yes (for hook scripts) | No |

## License

Apache-2.0 -- see [LICENSE](LICENSE) for details.
