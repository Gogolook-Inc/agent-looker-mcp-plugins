# Agent Looker for ChatGPT Web

[繁體中文](README_zh-TW.md)

The Agent Looker plugin for ChatGPT Web (chatgpt.com and ordinary chats in the ChatGPT apps), as it is listed in the ChatGPT plugin directory: skills plus the [Agent Looker](https://agentlooker.ai/) MCP server, with nothing that needs a local machine. This folder is what `scripts/package-chatgpt.mjs` zips for upload at [platform.openai.com/plugins](https://platform.openai.com/plugins).

It is not the plugin to install from a marketplace. For ChatGPT Desktop Codex (the desktop app in Work or Codex mode), which can run hooks, use [`plugins/agent-plugins`](../agent-plugins/README.md).

## What it does

**Skills** tell the model when to call the MCP tools:

| Skill | When | MCP tool |
|-------|------|----------|
| `check-url-safety` | Before opening, downloading, or following any URL | `check_url_safety` |
| `check-text-safety` | After reading web pages, search results, files, emails, pasted text, or connected-app output | `check_text_safety` |
| `report-risk-url` | When a suspicious URL turns up | `report_risk_url` |
| `report-risk-text` | When prompt injection, hidden instructions, or leaked secrets turn up | `report_risk_text` |
| `account-summary` | When you ask what Agent Looker checked or blocked, or how many credits are left | `get_account_summary` |
| `setup` | When the user sets the plugin up after installing it | None of its own |

There are no hooks. A plugin from the directory cannot register one, and ChatGPT on the web has nowhere to run it, so nothing forces a check: the model decides, guided by three things.

| Guidance | Where it comes from | Applies |
|---|---|---|
| Skill descriptions and instructions | `skills/` in this folder | Whenever the plugin is enabled |
| Tool descriptions | The Agent Looker MCP server | Whenever the plugin is enabled |
| Custom instructions | The setup skill offers a text that the user pastes into their ChatGPT settings | Every new chat, once the user has added it |

The skills ask for checks during any task that touches outside sources, not only when the user asks about security. They also ask the model to say so when a check changes what it does or when it files a report.

### Setup after installation

`skills/setup/` is the plugin's onboarding skill (`onboardingSkill` in `plugin.json`): ChatGPT runs it when the user chooses to set the plugin up after installing it. It explains what Agent Looker does, confirms that the MCP tools are connected, offers one test check, and offers the custom instructions text. It exists only in this plugin and is written here, not in `shared/`. The packaging script fails when that text is longer than the 1,500 characters ChatGPT accepts.

## How it differs from `plugins/agent-plugins`

| | `plugins/agent-plugins` | This folder |
|---|---|---|
| Reaches the user through | A plugin marketplace added from this repository | The ChatGPT plugin directory, as a ZIP |
| Hooks | `SessionStart`, `PreToolUse`, `PostToolUse` | None; the directory rejects a ZIP that has any |
| Skill wording | Checks run silently | The model tells the user when a check changes what it does and when it reports something |
| MCP sign-in | Found by the host from the server | Declared in the ZIP: OAuth with dynamic client registration |

Both carry the same version; the packaging script fails when they differ.

## Build the ZIP

```bash
node scripts/sync.mjs               # at the repo root: regenerate skills and environment URLs
node scripts/package-chatgpt.mjs    # writes dist/agent-looker-chatgpt-<version>-<environment>.zip
```

The ZIP is this folder with two differences:

- The READMEs are left out. They are for people, not for the host.
- The OAuth declaration is added to `mcp.json`. Its URLs follow the environment, so the script derives them from the MCP URL.

The script checks the package against the documented limits (name, text lengths, icons, skill frontmatter, one MCP server, no hooks) and fails on a breach. The [sync workflow](../../.github/workflows/sync.yml) builds the ZIP on every run and keeps it as a workflow artifact; a push to `production` also publishes it as a GitHub release tagged `chatgpt-<YYYYMMDD>-<letter>`.

### Do not install the ZIP yourself to test the MCP server

A ZIP uploaded through **Add plugin** in the ChatGPT desktop app installs the skills but drops the MCP server: the desktop loader does not accept the OAuth declaration in `mcp.json` (seen in December 2026). To try the server in ChatGPT, add it as a custom MCP server by its URL.

## Submitting

Only a package built on `production` can be submitted. The rest happens in the dashboard and is not in the ZIP: domain verification of the MCP host, the tool scan, a reviewer test account, five positive and three negative test cases, and a demo recording. Every new upload needs a higher `version` in `plugin.json`, here and in `plugins/agent-plugins/plugin.json`.

## Structure

`skills/*/SKILL.md` is generated from `shared/` by `scripts/sync.mjs` at the repo root: edit `shared/`, never the copies here. Text meant for this plugin alone goes in a `<!-- @only chatgpt -->` block there.

```
plugins/chatgpt/
  plugin.json              # portable manifest, OpenAI settings in extensions.com.openai
  mcp.json                 # streamable-http server; the script adds the OAuth declaration
  skills/*/                # SKILL.md (generated) + agents/openai.yaml
  skills/setup/            # the onboarding skill, written here
  assets/                  # icon.png 128px, logo.png 512px
```

## License

Apache-2.0 -- see [LICENSE](LICENSE).
