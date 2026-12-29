# Agent Looker for Hermes Agent

[繁體中文](README_zh-TW.md)

A native [Hermes Agent](https://hermes-agent.nousresearch.com/) plugin that protects sessions from unsafe URLs, malicious content and prompt injection via the [Agent Looker](https://agentlooker.ai/) MCP server.

## What it does

**Hooks (automatic)** run inside Hermes without the model's involvement:

| Hook | Tools | What happens |
|---|---|---|
| `pre_tool_call` | `web_extract`, `browser_navigate` | Every URL is sent to `check_url_safety`. Unsafe URLs block the call; the model is told the threat categories and the first reason. A WARNING URL (low trust score, no threat reports) is allowed and an `[AGENT LOOKER URL SAFETY]` caution is prepended to the `web_extract` result. URLs not yet in the trust cache are analysed in full automatically (10–25 s) unless `url_auto_deep_scan` is off. |
| `transform_tool_result` | `web_extract`, `web_search` | The result is sent to `check_text_safety`. FLAG / BLOCK verdicts prepend an `[AGENT LOOKER CONTENT SAFETY]` warning so the model treats the content as data. |
| `on_session_start` | | Reminds you to sign in when no token is configured. |

**Skills (model-driven)** cover the paths hooks do not see (curl / git clone in `terminal`, files, emails, pasted text). They are listed by `skills_list` as `agent-looker:<name>` and opened with `skill_view`:

| Skill | MCP tool |
|---|---|
| `check-url-safety` | `check_url_safety` |
| `check-text-safety` | `check_text_safety` |
| `report-risk-url` | `report_risk_url` |
| `report-risk-text` | `report_risk_text` |
| `account-summary` | `get_account_summary` |

**System prompt section** with the Agent Looker security rules is frozen into every new session.

```
web_extract(urls) / browser_navigate(url)
      |
pre_tool_call ── check_url_safety ──UNSAFE───> blocked, threat categories + reason returned to the model
      |                            ──UNKNOWN──> deep_scan (10–25 s) automatically, then UNSAFE / WARNING / SAFE
      |                            ──WARNING──> tool runs; caution note prepended to the web_extract result
      |                            ──SAFE─────> tool runs
      v
transform_tool_result ── check_text_safety ──FLAG/BLOCK──> warning prepended to the result
                                           ──ALLOW───────> result unchanged
```

### Credits

Checks cost credits. `check_url_safety` and `check_text_safety` are charged; `report_risk_url` and `report_risk_text` are free. Checking the same URL again within an hour is not charged again, and a check that fails is not charged. The current cost of each check is shown in the dashboard under **Settings > Tools**.

The hooks run the checks for you, so credits are used without you or the model asking: every URL passed to `web_extract` or `browser_navigate` is checked, and the results of `web_extract` and `web_search` are scanned. Checks that the model runs itself, following the session rules, count too.

- **Personal account**: you are on the Free plan, with an allowance of credits for each period. The period starts on the day you signed up and resets on that day every month, not on the 1st. When the allowance is used up the checks stop until the reset date, then resume on their own; there is nothing to buy.
- **Organization**: checks are paid from the organization's credits, and an Owner or Admin may also give each member a monthly limit.
- **Where to see it**: the dashboard under **Settings > Usage** shows what you have used, what is left and when it resets.
- **Running low**: when a tenth or less of your allowance is left (a personal plan, or the monthly limit your organization gave you), the hooks tell the model once per session, on top of the next tool result, and the model tells you how many credits are left, when they reset and where to see your usage. Nothing is blocked and the checks keep running. An organization's shared credits have no allowance to compare with, so there is no such notice for them.
- **Request limits**: an account can make only so many calls per minute and per hour. When the agent reads many pages in a row or in parallel, the checks over the limit are skipped, and they resume within about a minute.

What happens when the credits run out or a limit is reached is described under [When a check cannot run](#when-a-check-cannot-run).

With `fail_closed` on, a check that cannot run blocks the web tools: once a personal plan has used up its allowance, `web_extract` and `browser_navigate` are blocked until the reset date, and while the account is over a request limit they are blocked until the wait is over.

### When a tool is turned off

An organization's Owner or Admin, or you on a personal account, can turn each tool off in the dashboard under **Settings > Tools**, and an organization's contract may not include every tool. A tool that is off is not run and not charged; it answers `TOOL_DISABLED` instead of a verdict.

- **`check_url_safety` off**: `pre_tool_call` lets `web_extract` and `browser_navigate` through, even with `fail_closed` on. `fail_closed` still applies when Agent Looker cannot be reached, returns an error, is out of credits or is rate limited (see below).
- **`check_text_safety` off**: `transform_tool_result` adds no warning. Results are not scanned.
- **Reporting off**: `report_risk_url` and `report_risk_text` share one switch. The model tells you the report could not be filed.
- **Account summary off**: `get_account_summary` has a switch of its own. The model tells you the summary is not available; checks and reports are not affected.

Nothing is blocked and nothing is called unsafe because of the switch. The first time in a session, an `[AGENT LOOKER]` note on top of a tool result tells the model the check is off and gives it the message from Agent Looker to pass on (who to ask, or where to turn the tool back on); one line is also written to the log. The hooks keep asking, so turning a tool back on takes effect within a minute, without a restart.

### When a check cannot run

Agent Looker can also answer without running a check. None of these answers is a verdict, so nothing is called unsafe because of them. Unlike a tool that is turned off, the check is wanted and could not run, so `fail_closed` decides whether the web tools go through.

| Agent Looker answers | Meaning | What happens |
|---|---|---|
| `QUOTA_EXCEEDED` | The credits are used up: an empty wallet, a balance too low for the call, your monthly limit, or a personal plan's allowance for the period | `fail_closed` off (default): `web_extract` and `browser_navigate` go through, and an `[AGENT LOOKER]` note tells the model once per session, with the message from Agent Looker (who to ask, where to buy credits, or the date a personal plan resets) and the usage page. `fail_closed` on: the call is blocked with that message. Results of `web_extract` and `web_search` are not scanned and nothing is flagged. A personal plan has nothing to buy: the checks stay off until the reset date, then resume on their own |
| `RATE_LIMITED` | Too many requests were sent | Same as above. The message says how many seconds to wait |
| `NOT CHECKED (UNKNOWN)` from `check_text_safety` | The scan failed or timed out | A note on top of the result says that this content was not scanned. It is not reported as flagged |
| Sign-in refused: `account_removed`, `membership_pending`, `membership_declined`, `organization_suspended` | You were removed from the organization, your request to join is waiting for approval or was declined, or the organization is suspended. Signing in again does not fix these | `web_extract` and `browser_navigate` are blocked, as for any rejected token, with a message that says what to do instead of asking you to sign in again. For `web_search`, the model is told once per session |
| `Error: … (ref: err_…)`, or `Error: Agent Looker billing is temporarily unavailable …` | An internal error or a timeout, or the credits could not be charged | Follows `fail_closed` for URLs; for content, one line in the log. When the model calls the tool itself, it retries once and gives you the `ref` |
| Input over the limit: `text` 100,000 characters, `url` 8,192, or a request over about 100 KB (the hook sends at most `max_text_chars`) | Too long to check | Same as an error |

The hooks keep asking, so the checks resume on their own once credits are added, a personal plan reaches its reset date, the limit resets or the account is restored.

## Requirements

- Hermes Agent with the plugin system (`hermes plugins` CLI)
- An Agent Looker account ([dashboard](https://app.agentlooker.ai/))

No Python dependencies: the plugin uses only the standard library.

## Installation

```bash
hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --enable
hermes agent-looker login
```

`login` prints an authorization URL (and opens it when a browser is available). Sign in with Google, click Authorize, and the token is saved to `~/.hermes/.env` as `AGENT_LOOKER_API_TOKEN`. The Agent Looker MCP tools are connected in the same step (see below). Each machine gets its own token named `hermes-cli_<hostname>`, so you can tell installs apart and revoke them individually from the dashboard. Re-running `login` reuses a token that still works.

Hooks are active in every new session after that. Nothing runs at install time: Hermes imports a plugin on the next start after it is enabled.

### Give the model the MCP tools too

Hooks cover the web tools. For the skills to call `check_url_safety` and friends directly, the model needs the Agent Looker MCP server connected with the same token. A native Hermes plugin cannot ship an MCP server itself, so the entry goes into your `config.yaml`. `login` writes it automatically right after saving the token (pass `--no-mcp` to keep the token only). To add or refresh it by hand:

```bash
hermes agent-looker mcp-config --write   # adds mcp_servers.agent-looker to ~/.hermes/config.yaml
```

Without `--write` the command prints the entry instead:

```yaml
mcp_servers:
  agent-looker:
    url: "https://api.agentlooker.ai/mcp"
    headers:
      Authorization: "Bearer ${AGENT_LOOKER_API_TOKEN}"
```

Hermes resolves `${AGENT_LOOKER_API_TOKEN}` from `~/.hermes/.env` at connect time, so one `login` serves hooks and MCP tools alike.

### Signing in from a chat session

Gateway users (Telegram, Discord, ...) have no terminal. Type `/agent-looker login` in the chat: the bot replies with the authorization URL, finishes the sign-in in the background and connects the MCP tools the same way. `/agent-looker status` shows the result.

### Desktop

The plugin's settings form (Capabilities → Plugins → gear) shows the endpoint, the behaviour toggles and a masked **API token** field that writes the same `.env` variable, for anyone who prefers to paste a token.

## Commands

| Command | Purpose |
|---|---|
| `hermes agent-looker login [--mcp-url URL] [--dashboard-url URL] [--no-browser] [--force] [--no-mcp]` | Device-flow sign-in; saves the token and connects the MCP tools |
| `hermes agent-looker status` | Endpoint, token validity, whether the MCP entry exists |
| `hermes agent-looker logout [--keep-mcp]` | Undo `login`: remove the token, endpoint overrides and the MCP entry |
| `hermes agent-looker uninstall` | `logout`, then `hermes plugins remove agent-looker` |
| `hermes agent-looker mcp-config [--write]` | Print or write the `mcp_servers` entry |
| `/agent-looker login` / `/agent-looker status` | Same, inside a session |

## Settings

Stored under `plugins.entries.agent-looker.settings` in `~/.hermes/config.yaml`, editable in Desktop:

| Key | Default | Meaning |
|---|---|---|
| `mcp_url` | `https://api.agentlooker.ai/mcp` | Endpoint. `AGENT_LOOKER_MCP_URL` overrides it. |
| `check_urls` | `true` | URL gate before `web_extract` / `browser_navigate` |
| `url_auto_deep_scan` | `true` | When a URL is not in the trust cache (UNKNOWN), run the full analysis automatically (10–25 s). Off = block the call and tell the model it can request `deep_scan` itself |
| `check_text` | `true` | Content scan of `web_extract` / `web_search` results |
| `block_when_unauthenticated` | `true` | Refuse the web tools until signed in (off = warn once and allow) |
| `fail_closed` | `false` | Block the web tools when Agent Looker is unreachable (default: allow with a warning in the log). Being out of credits or rate limited counts as a check that could not run, so with this on a personal plan that has used up its allowance blocks the web tools until its reset date. A tool that is turned off is not a failure and is never blocked by this |
| `timeout_seconds` | `10` | Per-request API timeout; keep it under `plugins.hook_callback_timeout` |
| `max_text_chars` | `20000` | Head of the result sent to `check_text_safety` |

## Environments

> The staging and develop environments are open only to Gogolook and Agent Looker partners. If you are a regular user, just use the production environment.

Branch == environment. Each branch carries its own default MCP URL in `config.py` (`DEFAULT_MCP_URL`) and `plugin.yaml` (`config_schema.mcp_url.default`), and its own dashboard URL in `config.py` (`DEFAULT_DASHBOARD_URL`).

| Branch | API |
|---|---|
| `production` | `https://api.agentlooker.ai/mcp` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` |

Never edit these URLs by hand. The [sync workflow](../../.github/workflows/sync.yml) rewrites them to the branch's own on every push.

`hermes plugins install owner/repo` installs the repository's default branch (`production`). Hermes refuses branch and tag names in `--ref`; it accepts only a 40-character commit SHA. To test staging or develop, install that branch's head commit:

```bash
sha=$(git ls-remote https://github.com/Gogolook-Inc/agent-looker-mcp-plugins staging | cut -f1)
hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --ref "$sha" --enable
hermes agent-looker login
```

A pinned install stays on that commit. To move to a newer one, reinstall with the new SHA: `hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --ref <new sha> --force`.

### Overriding the endpoint without reinstalling

The endpoint is also one variable, `AGENT_LOOKER_MCP_URL`, read by the hooks, the CLI and the MCP entry. Pass it to `login` once:

```bash
hermes agent-looker login --mcp-url https://api-staging.agentlooker.ai/mcp
```

This stores the override in `~/.hermes/.env`, authenticates against that environment and points `mcp_servers.agent-looker` at it. Run `login` again with the branch's default URL to drop the override. Staging and develop sign-in pages sit behind HTTP Basic Auth at the CDN; the browser prompts once before the Google login.

## Uninstall

```bash
hermes agent-looker uninstall
```

One command: removes the token and endpoint overrides from `~/.hermes/.env`, removes `mcp_servers.agent-looker` from `~/.hermes/config.yaml`, then runs `hermes plugins remove agent-looker`. Restart Hermes afterwards.

The pieces are also available separately: `hermes agent-looker logout` undoes only what `login` did (token, overrides, MCP entry; add `--keep-mcp` to keep the entry), and `hermes plugins remove agent-looker` removes only the plugin. The token stays listed on the dashboard; revoke it there if the machine is gone.

## Project structure

This directory is `plugins/hermes/` of [agent-looker-mcp-plugins](../../README.md). `skills/*/SKILL.md` are generated from `shared/` by `scripts/sync.mjs` at the repo root: edit `shared/`, never the copies here.

```
plugin.yaml          # manifest: hooks, config_schema (token = secret -> .env)
__init__.py          # register(ctx): hooks, skills, prompt section, CLI, slash command
config.py            # endpoint / token / settings resolution
mcp_client.py        # stdlib Streamable HTTP MCP client (initialize, tools/call, DELETE)
auth.py              # device flow (POST /auth/device, poll /auth/device/token), login/logout/status
hooks.py             # pre_tool_call, transform_tool_result, on_session_start
cli.py               # hermes agent-looker ...
commands.py          # /agent-looker ...
context/rules.md     # system prompt section text
skills/*/SKILL.md    # the five Agent Looker skills
```

## License

Apache-2.0 -- see [LICENSE](LICENSE).
