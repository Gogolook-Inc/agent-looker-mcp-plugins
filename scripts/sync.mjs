#!/usr/bin/env node
// Regenerates every file under plugins/ that is derived from shared/ or from the environment.
//
//   node scripts/sync.mjs                 write, using the environment named in ./ENVIRONMENT
//   node scripts/sync.mjs --env staging   write, and switch ./ENVIRONMENT to staging
//   node scripts/sync.mjs --check         write nothing; exit 1 if anything is out of date
//   node scripts/sync.mjs --check --any-env   same, but do not look at which environment the files carry
//
// Each platform installs only its own plugins/<platform>/ directory, so nothing in there can
// reference shared/ at runtime. The derived files are therefore committed, and CI runs --check.
//
// CI checks pull requests with --any-env. A release pull request (develop -> staging -> production)
// carries the URLs of the branch it comes from, and a later one mixes both branches' URLs, so the
// environment cannot be judged there. It is set after the merge, by the sync on push.
//
// What is derived:
//   skills   shared/skills/<name>/SKILL[.<variant>].md  ->  plugins/<platform>/skills/<name>/SKILL.md
//   rules    shared/rules/*.md                          ->  the platform's hook / context files
//   env      the MCP and dashboard URLs of the current environment  ->  the files listed in `pin`
//
// Node >= 18, standard library only.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = "ENVIRONMENT";
// The two URLs that differ per environment, as they appear in pinned files. A pinned file may hold
// either or both; every match is rewritten to the current environment's value.
const ENV_URLS = [
  { key: "mcpUrl", re: /https:\/\/api[a-z.-]*\.agentlooker\.ai\/mcp/g },
  { key: "dashboardUrl", re: /https:\/\/app[a-z.-]*\.agentlooker\.ai\/dashboard/g },
];

const hookPayload = (event, text, indent) =>
  JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }, null, indent);

// Cowork has no script runtime we can rely on, so the hook prints a static payload with printf.
// The payload sits inside a single-quoted shell string, hence no single quotes in the rules.
function coworkHookCommand(event, text) {
  const payload = hookPayload(event, text);
  if (payload.includes("'")) {
    throw new Error("shared/rules/claude.md must not contain a single quote (') — the Cowork hook wraps it in a single-quoted shell string");
  }
  return `printf '%s\n' '${payload}'`;
}

// `pin` lists the files whose environment URLs follow the branch. `{skill}` expands to every skill.
const PLATFORMS = {
  "claude-code": {
    dir: "plugins/claude-code",
    skillVariant: "claude",
    // The endpoint is still the AGENT_LOOKER_MCP_URL variable at runtime; what is pinned is the
    // default that applies when the variable is unset, in the hooks / setup and in the MCP entry.
    pin: ["lib/config.mjs", ".mcp.json"],
    generate: ({ rules }) => ({
      "bin/append.md": `<!-- BEGIN:agent-looker-security -->\n${rules.claude}\n<!-- END:agent-looker-security -->`,
    }),
  },
  "claude-cowork": {
    dir: "plugins/claude-cowork",
    skillVariant: "claude",
    pin: [".mcp.json"],
    generate: ({ rules }) => {
      const entry = (event) => [{ matcher: "*", hooks: [{ type: "command", command: coworkHookCommand(event, rules.claude) }] }];
      const hooks = { hooks: { PreToolUse: entry("PreToolUse"), PostToolUse: entry("PostToolUse") } };
      return { "hooks/hooks.json": JSON.stringify(hooks, null, 2) + "\n" };
    },
  },
  "agent-plugins": {
    dir: "plugins/agent-plugins",
    pin: ["mcp.json", "skills/{skill}/agents/openai.yaml"],
    generate: ({ rules }) => ({
      "context/session-start.json": hookPayload("SessionStart", rules["agent-plugins"], 2) + "\n",
      "context/pre-context.json": hookPayload("PreToolUse", rules["agent-plugins"], 2) + "\n",
      "context/post-context.json": hookPayload("PostToolUse", rules["agent-plugins"], 2) + "\n",
    }),
  },
  // What scripts/package-chatgpt.mjs zips for the ChatGPT plugin directory. No hooks: a directory
  // plugin cannot carry any, so the skills are all the guidance it ships.
  chatgpt: {
    dir: "plugins/chatgpt",
    // Skills written here and not in shared/: no other platform has a setup step to run them in.
    ownSkills: ["setup"],
    pin: ["mcp.json", "skills/{skill}/agents/openai.yaml", "skills/setup/agents/openai.yaml"],
  },
  hermes: {
    dir: "plugins/hermes",
    pin: ["config.py", "plugin.yaml"],
  },
};

const abs = (...parts) => path.join(ROOT, ...parts);
const read = (rel) => fs.readFileSync(abs(rel), "utf8");
const exists = (rel) => fs.existsSync(abs(rel));
const subdirs = (rel) =>
  exists(rel) ? fs.readdirSync(abs(rel), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];

function parseArgs(argv) {
  const args = { check: false, anyEnv: false, env: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--check") args.check = true;
    else if (argv[i] === "--any-env") args.anyEnv = true;
    else if (argv[i] === "--env") args.env = argv[++i];
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (args.anyEnv && (!args.check || args.env)) throw new Error("--any-env goes with --check and without --env");
  return args;
}

// Keeps the lines outside any block, plus the blocks addressed to this platform:
//   <!-- @only claude-code -->  ...  <!-- @end -->        (several ids: separate with spaces)
function renderSkill(source, platformId) {
  const out = [];
  let only = null;
  for (const [index, line] of read(source).split("\n").entries()) {
    const where = `${source}:${index + 1}`;
    const open = line.match(/^<!-- @only (.+) -->$/);
    if (open) {
      if (only) throw new Error(`${where}: @only blocks cannot be nested`);
      only = open[1].trim().split(/\s+/);
      const unknown = only.filter((id) => !PLATFORMS[id]);
      if (unknown.length) throw new Error(`${where}: unknown platform ${unknown.join(", ")}`);
    } else if (line === "<!-- @end -->") {
      if (!only) throw new Error(`${where}: @end without @only`);
      only = null;
    } else if (!only || only.includes(platformId)) {
      out.push(line);
    }
  }
  if (only) throw new Error(`${source}: @only block is never closed`);
  return out.join("\n");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const environments = JSON.parse(read("shared/environments.json"));
  const current = exists(ENV_FILE) ? read(ENV_FILE).trim() : null;
  const env = args.anyEnv ? null : args.env ?? current;
  if (!args.anyEnv && (!env || !environments[env])) {
    throw new Error(`unknown environment "${env}" — expected one of: ${Object.keys(environments).join(", ")}`);
  }
  for (const [name, values] of Object.entries(environments)) {
    for (const { key, re } of ENV_URLS) {
      if (!new RegExp(`^${re.source}$`).test(values[key] ?? "")) {
        throw new Error(`shared/environments.json: "${name}" has no valid ${key}`);
      }
    }
  }
  const mcpUrl = env && environments[env].mcpUrl;
  const pinEnv = (text) => ENV_URLS.reduce((out, { key, re }) => out.replace(re, environments[env][key]), text);

  const skills = subdirs("shared/skills");
  const rules = Object.fromEntries(
    fs.readdirSync(abs("shared/rules")).filter((f) => f.endsWith(".md")).map((f) => [f.slice(0, -3), read(`shared/rules/${f}`).replace(/\n+$/, "")]),
  );

  const wanted = new Map(env ? [[ENV_FILE, env + "\n"]] : []);
  const problems = [];

  for (const [id, platform] of Object.entries(PLATFORMS)) {
    const at = (rel) => `${platform.dir}/${rel}`;

    for (const skill of skills) {
      const variant = `shared/skills/${skill}/SKILL.${platform.skillVariant}.md`;
      const source = platform.skillVariant && exists(variant) ? variant : `shared/skills/${skill}/SKILL.md`;
      wanted.set(at(`skills/${skill}/SKILL.md`), renderSkill(source, id));
    }
    const own = platform.ownSkills ?? [];
    for (const name of own) {
      if (skills.includes(name)) problems.push(`${at(`skills/${name}`)} is listed in ownSkills but shared/skills has a skill of that name`);
      else if (!exists(at(`skills/${name}/SKILL.md`))) problems.push(`${at(`skills/${name}/SKILL.md`)} is listed in ownSkills but does not exist`);
    }
    for (const stray of subdirs(at("skills")).filter((name) => !skills.includes(name) && !own.includes(name))) {
      problems.push(`${at(`skills/${stray}`)} has no source in shared/skills — add one, list it in ownSkills, or delete the directory`);
    }

    for (const [rel, content] of Object.entries(platform.generate?.({ rules }) ?? {})) wanted.set(at(rel), content);

    const pinned = platform.pin.flatMap((rel) => (rel.includes("{skill}") ? skills.map((s) => rel.replace("{skill}", s)) : [rel]));
    for (const rel of pinned) {
      if (!exists(at(rel))) { problems.push(`${at(rel)} is listed in pin but does not exist`); continue; }
      const text = read(at(rel));
      if (!ENV_URLS.some(({ re }) => text.match(re))) { problems.push(`${at(rel)} is listed in pin but contains no Agent Looker MCP or dashboard URL`); continue; }
      if (env) wanted.set(at(rel), pinEnv(text));
    }
  }

  const stale = [...wanted].filter(([rel, content]) => !exists(rel) || read(rel) !== content).map(([rel]) => rel);

  if (args.check) {
    for (const rel of stale) problems.push(`${rel} is out of date${env ? ` for "${env}"` : ""}`);
  } else {
    for (const rel of stale) {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
      fs.writeFileSync(abs(rel), wanted.get(rel));
      console.log(`updated ${rel}`);
    }
  }

  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    if (args.check) console.error(`\nRun \`node scripts/sync.mjs${env ? ` --env ${env}` : ""}\` and commit the result. Edit shared/, never the generated copies.`);
    process.exit(1);
  }
  const scope = env ? `${env} (${mcpUrl})` : "any environment";
  console.log(`✓ ${scope}: ${wanted.size} derived files ${args.check ? "are up to date" : stale.length ? "synced" : "already up to date"}`);
}

try {
  main();
} catch (error) {
  console.error(`✗ ${error.message}`);
  process.exit(1);
}
