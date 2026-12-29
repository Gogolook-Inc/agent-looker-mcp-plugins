# Agent Looker plugins

[繁體中文](README_zh-TW.md)

Every [Agent Looker](https://agentlooker.ai/) plugin in one repository. Each plugin protects an AI agent from unsafe URLs, malicious content and prompt injection through the Agent Looker MCP server; they differ only in how each platform packages hooks, skills and credentials.

| Platform | Directory | Format | Install guide |
|---|---|---|---|
| Claude Code | [`plugins/claude-code`](plugins/claude-code) | Claude plugin, Node hooks, API token | [README](plugins/claude-code/README.md) |
| Claude Cowork | [`plugins/claude-cowork`](plugins/claude-cowork) | Claude plugin, static hooks, OAuth | [README](plugins/claude-cowork/README.md) |
| ChatGPT Desktop Codex and other Agent Plugins hosts | [`plugins/agent-plugins`](plugins/agent-plugins) | [Agent Plugins](https://agent-plugins.org/) portable format, with hooks | [README](plugins/agent-plugins/README.md) |
| ChatGPT Web | [`plugins/chatgpt`](plugins/chatgpt) | The same format without hooks, a ZIP for the ChatGPT plugin directory | [README](plugins/chatgpt/README.md) |
| Hermes Agent | [`plugins/hermes`](plugins/hermes) | Native Hermes plugin (Python) | [README](plugins/hermes/README.md) |

## Install

```bash
# Claude Code
claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins
claude plugin install agent-looker-for-claude-code@agent-looker

# Hermes Agent
hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --enable
```

- **Claude Cowork**: Customize → Plugins → Add marketplace → `Gogolook-Inc/agent-looker-mcp-plugins`, then install **agent-looker-for-claude-cowork**.
- **ChatGPT Desktop Codex**: Plugins → Add plugin marketplace → Source `Gogolook-Inc/agent-looker-mcp-plugins`, Git ref `production`.
- **ChatGPT Web**: install **Agent Looker** from the ChatGPT plugin directory once it is listed there. Until then, add the MCP server by its URL, `https://api.agentlooker.ai/mcp`; that gives the tools without the skills.

Sign-in and the remaining steps are in each plugin's README.

### Let your agent install it

[AGENT_INSTALL.md](AGENT_INSTALL.md) is the same install written for an AI agent: how it works out which plugin fits, which steps it can run itself, which ones it has to hand to you, and how to verify the result. Paste this into the agent:

```
Please install the Agent Looker plugin for the agent you are running in.

Read https://github.com/Gogolook-Inc/agent-looker-mcp-plugins/blob/production/AGENT_INSTALL.md and follow it. It is written for you: it says which plugin fits this agent, which steps you can run yourself, and which ones need me.
```

The same prompt works in an agent that has no plugin here yet, such as Muse. The guide tells such an agent how to set Agent Looker up with its own features: a connector for the MCP server, skills, and standing instructions. In Muse it also builds a Space with your account summary, from the reference in [`shared/dashboard/`](shared/dashboard/README.md). An agent without hooks is only told to run the checks; nothing blocks a fetch it did not check first.

## Environments

> The staging and develop environments are open only to Gogolook and Agent Looker partners. If you are a regular user, just use the production environment.

Branch == environment. The `production`, `staging` and `develop` branches each carry their own MCP and dashboard URLs, and `production` is the default branch.

| Branch | API | Dashboard |
|---|---|---|
| `production` | `https://api.agentlooker.ai/mcp` | `https://app.agentlooker.ai/dashboard` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` | `https://app-staging.agentlooker.ai/dashboard` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` | `https://app-develop.agentlooker.ai/dashboard` |

How a tester picks an environment depends on what the platform allows:

| Platform | How to install staging / develop |
|---|---|
| Claude Code | Add the marketplace at that branch, `claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins@staging`, then install and run `setup.mjs` without flags. Each branch's plugin defaults to its own endpoint; `setup.mjs --mcp-url <url>` overrides it. |
| Claude Cowork | Add the testers-only marketplace `Gogolook-Inc/agent-looker-mcp-plugins-internal` and install `agent-looker-for-claude-cowork-staging` or `-develop`. Each one is the `plugins/claude-cowork` directory of that branch. The marketplace in this repo lists production only. |
| ChatGPT Desktop Codex | Enter `staging` or `develop` as the Git ref when adding the marketplace. |
| ChatGPT Web | The plugin directory lists production only. Add that environment's MCP server by its URL; the ZIP built on each branch is for trying the upload checks, not for installing. |
| Hermes | Install the branch head with `--ref <commit SHA>`, then `hermes agent-looker login`. Or `hermes agent-looker login --mcp-url <url>` without reinstalling. |

`ENVIRONMENT` at the repo root names the environment of the branch you are on. Everything else follows from it: `scripts/sync.mjs` writes that environment's URLs into the files each platform reads. Never edit those URLs by hand. On every push to one of the three branches the [sync workflow](.github/workflows/sync.yml) re-runs the sync for that branch and commits the result, so promoting develop → staging → production cannot carry the wrong URL upward.

A pull request is checked only for copies that are out of step with `shared/`. Its URLs are not checked: a release pull request (develop → staging, staging → production) carries the URLs of the branch it comes from until it is merged. Merge release pull requests with a merge commit, not a squash; after a squash the next release conflicts on every file that holds a URL.

## Layout

```
.claude-plugin/marketplace.json   # Claude Code + Claude Cowork marketplace
.agents/plugins/marketplace.json  # Agent Plugins marketplace (ChatGPT Desktop Codex)
ENVIRONMENT                       # production | staging | develop — the one value that differs per branch
AGENT_INSTALL.md                  # install guide written for an AI agent that installs on its user's behalf
shared/                           # single source for everything the platforms have in common
  environments.json               #   environment -> MCP URL and dashboard URL
  skills/<name>/SKILL.md          #   skill text (Agent Plugins, ChatGPT Web, Hermes)
  skills/<name>/SKILL.claude.md   #   Claude variant of the same skill (Claude Code, Claude Cowork)
  rules/claude.md                 #   the security rules injected on Claude
  rules/agent-plugins.md          #   the same rules worded for Agent Plugins hosts
  dashboard/                      #   reference page, icons and rules for a host that builds its own account dashboard
plugins/<platform>/               # what a platform installs: its own code plus generated copies
scripts/sync.mjs                  # shared/ + ENVIRONMENT -> plugins/
scripts/package-chatgpt.mjs       # plugins/chatgpt/ (ChatGPT Web) -> dist/*.zip for the ChatGPT plugin directory
.github/workflows/sync.yml        # checks pull requests, auto-syncs on push, builds the ChatGPT ZIP
```

Each platform installs only its own `plugins/<platform>/` directory, so a plugin cannot read `shared/` at runtime. The shared files are therefore copied into each plugin and committed.

## Account dashboard reference

[`shared/dashboard/`](shared/dashboard/README.md) holds the account dashboard that Agent Looker shows inside ChatGPT, as one self-contained [`reference.html`](shared/dashboard/reference.html) with its icons and a description of what to keep. An agent whose host can show a page of its own (a Muse Space, a canvas, an artifact) builds its version from it and fills it with live data from `get_account_summary`. Open `reference.html` in a browser to see it; it runs on sample data and says so.

When the ChatGPT page changes in the backend (`src/mcp/apps/widget.ts`), update `reference.html` and the README next to it in the same way. Nothing copies it for you, and `scripts/sync.mjs` does not touch this folder.

## Changing something

| You want to change | Edit | Then |
|---|---|---|
| A skill | `shared/skills/<name>/SKILL.md` and/or `SKILL.claude.md` | `node scripts/sync.mjs` |
| The security rules | `shared/rules/*.md` (Hermes keeps its own in `plugins/hermes/context/rules.md`) | `node scripts/sync.mjs` |
| An environment's URL | `shared/environments.json` | `node scripts/sync.mjs` |
| Hooks, manifests, CLI of one platform | `plugins/<platform>/` directly | nothing |
| Add a skill | new `shared/skills/<name>/` (also add `skills/<name>/agents/openai.yaml` under `plugins/agent-plugins/` and `plugins/chatgpt/`) | `node scripts/sync.mjs` |

Generated files, which you should not edit: `plugins/*/skills/*/SKILL.md`, `plugins/claude-code/bin/append.md`, `plugins/claude-cowork/hooks/hooks.json`, `plugins/agent-plugins/context/*.json`, and the MCP and dashboard URLs inside the files listed under `pin` in `scripts/sync.mjs`.

### Platform-specific text inside a shared skill

A platform uses `SKILL.<variant>.md` when its entry in `scripts/sync.mjs` names that variant and the file exists, otherwise `SKILL.md`. Inside either file, a block can be limited to some platforms:

```markdown
<!-- @only claude-cowork -->
In this environment you are the hook: call `check_url_safety` yourself.
<!-- @end -->
```

Platform ids are the directory names under `plugins/`; list several separated by spaces.

### Commands

```bash
node scripts/sync.mjs                 # regenerate for the environment in ./ENVIRONMENT
node scripts/sync.mjs --check         # is everything in step with shared/ and ./ENVIRONMENT?
node scripts/sync.mjs --check --any-env   # what CI runs on pull requests: the same, ignoring the environment
node scripts/sync.mjs --env staging   # switch the working tree to another environment

node scripts/package-chatgpt.mjs      # build dist/agent-looker-chatgpt-<version>-<environment>.zip
node scripts/package-chatgpt.mjs --check  # run the ChatGPT package checks without writing the ZIP

npm test --prefix plugins/claude-code
python3 -m unittest discover -s plugins/hermes/tests
```

### ChatGPT Web package

`scripts/package-chatgpt.mjs` builds the ZIP that is uploaded at [platform.openai.com/plugins](https://platform.openai.com/plugins) to list the plugin in the ChatGPT plugin directory. It is [`plugins/chatgpt/`](plugins/chatgpt/README.md), the ChatGPT Web plugin, which has no hooks; that README says what the script leaves out and adds.

The [sync workflow](.github/workflows/sync.yml) builds it on every run and keeps it as a workflow artifact named after the file, `agent-looker-chatgpt-<version>-<environment>.zip`. The download is the ZIP itself, ready to upload. A push to `production` also publishes it as a GitHub release, and that is the one to submit: the directory requires the production MCP server.

Releases are tagged `chatgpt-<YYYYMMDD>-<letter>`: the day in Taipei time, then `a` for the first release of that day, `b` for the second, up to `z`. The workflow creates the tag; do not push one by hand. A push that leaves the ZIP unchanged, such as a change to another plugin, publishes nothing.

The tag is not the plugin's version. Raise `version` in `plugins/chatgpt/plugin.json` and `plugins/agent-plugins/plugin.json` together before each new upload, because the directory rejects an upload with an unchanged version; the workflow warns when a release changes the package but not the version.

Work on a branch cut from `develop` and leave `ENVIRONMENT` as `develop`; CI sets it on the other two branches.

## Contributing

Contributions are welcome. Two kinds help the most.

### Contribute a skill

A skill tells an agent when and how to call an Agent Looker MCP tool. Skills are shared by every platform, so one contribution reaches all the plugins in this repo.

1. Add `shared/skills/<name>/SKILL.md` with `name` and `description` in its frontmatter. Add `SKILL.claude.md` next to it only if the Claude plugins need different wording.
2. Add `skills/<name>/agents/openai.yaml` under both `plugins/agent-plugins/` and `plugins/chatgpt/`; copy an existing one and change the `interface` block.
3. Run `node scripts/sync.mjs` and commit the generated copies together with the source.

Improving an existing skill takes the same path: edit the file under `shared/skills/`, then sync.

### Contribute support for another platform

Any agent platform that can connect to an MCP server can have an Agent Looker connector. Opening an issue first that describes how the platform loads plugins, hooks and MCP servers makes the review faster.

1. Add `plugins/<platform>/` with the platform's own manifest, its MCP connection, any hooks, and a `README.md` that covers install and sign-in.
2. Register the platform under `PLATFORMS` in `scripts/sync.mjs`: `dir`, `pin` (the files that contain the MCP or dashboard URL), and optionally `skillVariant` and `generate` (files derived from `shared/rules/`). The script then copies every shared skill into `plugins/<platform>/skills/`.
3. If the platform reads a marketplace file from the repo root, add it there.
4. Add the platform to the tables at the top of this README and under [Environments](#environments), then run `node scripts/sync.mjs`.

### Pull requests

Cut your branch from `develop` and open the pull request against `develop`. `node scripts/sync.mjs --check` and the tests under [Commands](#commands) must pass. Bug reports and ideas are welcome as issues.

## License

[Apache License 2.0](LICENSE). Each `plugins/<platform>/` directory carries a copy of the same license, because a platform installs only that directory.
