# Agent Looker - Claude Code Plugin

A [Claude Code](https://claude.ai/code) plugin that protects AI agents from unsafe URLs, malicious content, and prompt injection attacks via the [Agent Looker](https://agentlooker.ai/) MCP server.

## What it does

Agent Looker adds two layers of protection to your Claude Code sessions:

**Hooks (automatic)** -- System-level guards that run without Claude's involvement:

- **PreToolUse** -- Before every `WebFetch`, the URL is checked against the trust database. Unsafe URLs are blocked before Claude ever sees the response. URLs with a low trust score but no threat reports (WARNING) are let through with a caution note (read only: no credentials, downloads or code from them). URLs not yet in the trust cache are let through with a note telling Claude the page is unverified and how to request a full analysis (`deep_scan: true`, 10–25 s) before acting on it.
- **PostToolUse** -- After every `WebFetch` and `WebSearch`, the returned content is scanned for prompt injection, jailbreak attempts, PII leaks, and other risks.

**Skills (Claude-driven)** -- Four skills that teach Claude when and how to call Agent Looker's MCP tools:

| Skill | Trigger | Purpose |
|-------|---------|---------|
| `check-url-safety` | Before accessing any URL (curl, wget, git clone, etc.) | Covers URL access paths that hooks don't intercept |
| `check-text-safety` | When processing external text from any source | Covers content sources beyond WebFetch/WebSearch |
| `report-risk-url` | Proactively, when a suspicious URL is discovered | Phishing, malware, scam, suspicious redirects |
| `report-risk-text` | Proactively, when suspicious text is discovered | Prompt injection, jailbreak, data leaks |

Together, hooks enforce protection on the most common paths (`WebFetch`, `WebSearch`), while skills extend coverage to everything else.

## How protection works

```
WebFetch(url)
      |
      v
PreToolUse hook: web-checker
      |
      +-- check_url_safety --> UNSAFE  --> blocked (Claude never fetches)
      |                    --> SAFE    --> allowed
      |                    --> WARNING --> allowed; Claude is told the trust score is low and
      |                                    to read only (no credentials, downloads or code)
      |                    --> UNKNOWN --> allowed; Claude is told the URL is unverified and
      |                                    may run deep_scan (10–25 s) before acting on it
      v
   WebFetch executes
      |
      v
PostToolUse hook: text-checker
      |
      +-- check_text_safety --> BLOCK/FLAG --> Claude warned via additionalContext
                            --> ALLOW     --> pass through
```

A safe URL can still serve malicious content. URL checks and content checks are two independent layers.

## Requirements

- [Node.js](https://nodejs.org) >= 18
- [Claude Code](https://claude.ai/code) CLI or VS Code extension
- An Agent Looker account (sign up at the [dashboard](https://app.agentlooker.ai/))

## Installation

### Option A — Let Claude Code install for you

Paste the following prompt directly into your Claude Code agent:

```
Please install the Agent Looker plugin by running these 3 commands in order:

1. Run: claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins
2. Run: claude plugin install agent-looker-for-claude-code@agent-looker
3. Run: node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs
   IMPORTANT: run step 3 with run_in_background: true, then immediately use the Monitor tool on the returned PID to stream its output. When a line containing an authentication URL appears, show it to me and remind me to open it in my browser. Keep monitoring until I confirm I have signed in, then check that the process exited successfully.

After all steps complete, remind me to restart Claude Code to activate the plugin.
```

---

### Option B — CLI (manual)

#### 1. Install the plugin

```bash
claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins
claude plugin install agent-looker-for-claude-code@agent-looker
```

#### 2. Authenticate

After installing the plugin, run the setup script to authenticate:

```bash
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs
```

This will:
1. Print an authorization URL. Open it in your browser, sign in with Google, and click Authorize
2. Create (or reuse) a token for this machine named `claude-code-cli_<hostname>` and save it to the `env` block of `~/.claude/settings.json`
3. Install security rules into `~/.claude/CLAUDE.md`

Re-running setup on the same machine reuses the existing token; a different machine gets its own, so you can tell them apart and revoke them individually from the dashboard.

#### 3. Restart Claude Code

Then **restart Claude Code** to activate.

### Installing another environment (staging / develop)

> The staging and develop environments are open only to Gogolook and Agent Looker partners. If you are a regular user, just use the production environment.

Branch == environment. Each branch's plugin carries its own defaults, in `lib/config.mjs` and `.mcp.json`:

| Branch | MCP endpoint | Dashboard |
|---|---|---|
| `production` | `https://api.agentlooker.ai/mcp` | `https://app.agentlooker.ai/dashboard` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` | `https://app-staging.agentlooker.ai/dashboard` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` | `https://app-develop.agentlooker.ai/dashboard` |

Never edit these URLs by hand. The [sync workflow](../../.github/workflows/sync.yml) rewrites them to the branch's own on every push.

To install an environment, add the marketplace at its branch and run setup without flags:

```bash
claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins@staging
claude plugin install agent-looker-for-claude-code@agent-looker
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs
```

Setup prints `Using MCP endpoint: <url>` first, signs in to that endpoint, and clears an endpoint that an earlier setup stored. Switching to another branch therefore needs nothing else.

The marketplace can be added from one branch at a time. If it was added from another branch before, `claude plugin marketplace add` fails with "its source doesn't match". Remove it first with `claude plugin marketplace remove agent-looker`, which also uninstalls the plugin, then run the three commands above.

#### Overriding the endpoint

The endpoint is also a single environment variable, `AGENT_LOOKER_MCP_URL`, which the MCP server config, both hooks, and the setup script all read. To point the installed plugin at another backend without changing branches, pass it to setup:

```bash
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs --mcp-url https://api-staging.agentlooker.ai/mcp --dashboard-url https://app-staging.agentlooker.ai/dashboard
```

This stores the override in `~/.claude/settings.json` under `env` and authenticates against that endpoint. The dashboard lives on a different host, so pass `--dashboard-url` alongside it. Run setup again without flags to go back to the branch's defaults.

## Uninstall

```bash
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs --uninstall
```

This removes the Agent Looker entries from `~/.claude/settings.json`, the CLAUDE.md security rules, cached skills, and the plugin.

## Project structure

This directory is `plugins/claude-code/` of [agent-looker-mcp-plugins](../../README.md). `skills/*/SKILL.md` and `bin/append.md` are generated from `shared/` by `scripts/sync.mjs` at the repo root: edit `shared/`, never the copies here.

```
.claude-plugin/
  plugin.json          # Plugin metadata
.mcp.json              # MCP server connection config
hooks/
  hooks.json           # PreToolUse / PostToolUse hook definitions
bin/
  setup.mjs            # Authentication and setup CLI
  web-checker.mjs      # PreToolUse hook — URL safety check
  text-checker.mjs     # PostToolUse hook — content safety check
  append.md            # CLAUDE.md security rules template
lib/
  config.mjs           # Shared config loader (env vars, settings.json env, defaults)
  client-info.mjs      # MCP client name and version
skills/
  check-url-safety/    # Skill: check URLs before access
  check-text-safety/   # Skill: check text content safety
  report-risk-url/     # Skill: report suspicious URLs
  report-risk-text/    # Skill: report suspicious text
```

## License

Apache-2.0 -- see [LICENSE](LICENSE) for details.
