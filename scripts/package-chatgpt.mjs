#!/usr/bin/env node
// Builds the ZIP that is uploaded to the ChatGPT plugin directory (platform.openai.com/plugins).
//
//   node scripts/package-chatgpt.mjs               write dist/agent-looker-chatgpt-<version>-<environment>.zip
//   node scripts/package-chatgpt.mjs --out <dir>   write it somewhere else
//   node scripts/package-chatgpt.mjs --check       validate only, write nothing
//
// The package is plugins/agent-plugins/ with what the directory does not accept taken out and what
// it requires put in (https://developers.openai.com/plugins/deploy/submission):
//
//   left out   hooks/, context/ and the manifest's `hooks` entry. A ZIP with lifecycle hooks is
//              rejected; hooks only run for a plugin installed from a marketplace. The READMEs are
//              left out too, because they describe that install.
//   added      extensions["com.openai"].auth on the MCP server. The directory requires every server
//              to declare how it authenticates; ours uses OAuth with dynamic client registration.
//
// What goes in is an allowlist (PACKAGE below), so a new file under plugins/agent-plugins/ is not
// shipped until it is added there.
//
// Run scripts/sync.mjs first: the MCP URL in the package is whatever the working tree carries. Only
// a production package can be submitted; the others are for trying the upload checks.
//
// The checks below mirror the documented upload and submission rules, so a mistake fails here and
// not after an upload. The dashboard remains the authority.
//
// Node >= 18, standard library only. The ZIP is written by hand for that reason, and with fixed
// timestamps so that the same tree always gives the same bytes.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN_DIR = path.join(ROOT, "plugins/agent-plugins");

// Files and directories of plugins/agent-plugins/ that go into the package.
const PACKAGE = ["plugin.json", "mcp.json", "LICENSE", "assets", "skills"];

// OAuth endpoints of the Agent Looker MCP server, relative to its origin. They match what the
// server publishes at /.well-known/oauth-authorization-server.
const OAUTH = { authorize: "/authorize", token: "/token", register: "/register", scopes: ["mcp:tools"] };

const CATEGORIES = [
  "Productivity", "Creativity", "Developer Tools", "Business & Operations", "Data & Analytics", "Communication",
  "Education & Research", "Security", "Finance", "Healthcare", "Travel", "Entertainment", "Other",
];
const ICON_TYPES = [".png", ".jpg", ".jpeg", ".webp", ".svg"];
const MiB = 1024 * 1024;

const errors = [];
const warnings = [];

function parseArgs(argv) {
  const args = { check: false, out: path.join(ROOT, "dist") };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--check") args.check = true;
    else if (argv[i] === "--out" && argv[i + 1]) args.out = path.resolve(argv[++i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  return args;
}

// ---------- collect ----------

function walk(dir, rel, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.name === ".DS_Store") continue;
    if (entry.isSymbolicLink()) errors.push(`${relPath} is a symlink — the archive may only hold regular files`);
    else if (entry.isDirectory()) walk(path.join(dir, entry.name), relPath, out);
    else if (entry.isFile()) out.set(relPath, fs.readFileSync(path.join(dir, entry.name)));
  }
}

function collect() {
  const files = new Map();
  for (const name of PACKAGE) {
    const full = path.join(PLUGIN_DIR, name);
    if (!fs.existsSync(full)) { errors.push(`plugins/agent-plugins/${name} does not exist`); continue; }
    if (fs.statSync(full).isDirectory()) walk(full, name, files);
    else files.set(name, fs.readFileSync(full));
  }
  return files;
}

const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n");

function transformManifest(files) {
  const manifest = JSON.parse(files.get("plugin.json"));
  const openai = manifest.extensions?.["com.openai"];
  if (openai) {
    delete openai.hooks;
    delete openai.apps;
  }
  files.set("plugin.json", json(manifest));
  return manifest;
}

function transformMcp(files) {
  const mcp = JSON.parse(files.get("mcp.json"));
  for (const server of Object.values(mcp.mcpServers ?? {})) {
    const origin = new URL(server.url).origin;
    server.extensions ??= {};
    server.extensions["com.openai"] ??= {};
    server.extensions["com.openai"].auth ??= {
      type: "oauth",
      authorizationUrl: origin + OAUTH.authorize,
      tokenUrl: origin + OAUTH.token,
      registrationUrl: origin + OAUTH.register,
      client: { mode: "dcr" },
      baseScopes: OAUTH.scopes,
    };
  }
  files.set("mcp.json", json(mcp));
  return mcp;
}

// ---------- validate ----------

const oneLine = (text) => typeof text === "string" && text.trim() !== "" && !/[\r\n]/.test(text);

function checkText(label, value, max, { required = true, singleLine = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) errors.push(`${label} is required`);
    return;
  }
  if (typeof value !== "string") { errors.push(`${label} must be a string`); return; }
  if (singleLine && !oneLine(value)) errors.push(`${label} must be a single non-empty line`);
  if (value.length > max) errors.push(`${label} is ${value.length} characters, the limit is ${max}`);
}

function checkUrl(label, value, max) {
  if (typeof value !== "string" || !value.startsWith("https://") || !URL.canParse(value)) { errors.push(`${label} must be an absolute https:// URL`); return; }
  if (value.length > max) errors.push(`${label} is ${value.length} characters, the limit is ${max}`);
  const url = new URL(value);
  if (url.username || url.password || url.hash) errors.push(`${label} must not carry credentials or a fragment`);
}

// WCAG relative luminance, for the brand colour contrast rule.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

function checkColor(label, value, against) {
  if (value === undefined) return;
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) { errors.push(`${label} must be a six-digit hex colour like #10A37F`); return; }
  const ratio = contrast(value, against);
  if (ratio < 2) errors.push(`${label} ${value} has a contrast of ${ratio.toFixed(2)}:1 against ${against}, at least 2:1 is required`);
}

function checkIcon(label, ref, files, required) {
  if (ref === undefined) {
    if (required) errors.push(`${label} is required`);
    return;
  }
  if (typeof ref !== "string" || !ref.startsWith("./")) { errors.push(`${label} must be a path that starts with "./"`); return; }
  const rel = ref.slice(2);
  const data = files.get(rel);
  if (!data) { errors.push(`${label} points to ${ref}, which is not in the package`); return; }
  const ext = path.extname(rel).toLowerCase();
  if (!ICON_TYPES.includes(ext)) errors.push(`${label} ${ref} must be PNG, JPEG, WebP or SVG`);
  if (data.length > 5 * MiB) errors.push(`${label} ${ref} is larger than 5 MiB`);
  if (ext === ".png") {
    if (data.length < 24 || data.readUInt32BE(0) !== 0x89504e47) { errors.push(`${label} ${ref} is not a valid PNG`); return; }
    const [width, height] = [data.readUInt32BE(16), data.readUInt32BE(20)];
    if (width !== height) errors.push(`${label} ${ref} is ${width}x${height}, it must be square`);
    if (width < 48 || width > 4096) errors.push(`${label} ${ref} is ${width}px, it must be between 48 and 4096`);
  }
}

function checkManifest(manifest, files) {
  checkText("plugin.json name", manifest.name, 64);
  if (typeof manifest.name === "string" && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(manifest.name)) errors.push(`plugin.json name "${manifest.name}" must be lowercase letters and digits joined by single hyphens`);
  checkText("plugin.json version", manifest.version, 64);
  if (typeof manifest.version === "string" && !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(manifest.version)) errors.push(`plugin.json version "${manifest.version}" is not semver`);
  checkText("plugin.json description", manifest.description, 1024, { singleLine: false });
  if (manifest.homepage !== undefined) checkUrl("plugin.json homepage", manifest.homepage, 2048);
  if ((manifest.keywords ?? []).length > 25) errors.push("plugin.json keywords: at most 25");

  const openai = manifest.extensions?.["com.openai"];
  const ui = openai?.interface;
  if (!ui) { errors.push('plugin.json extensions["com.openai"].interface is required'); return; }
  const at = (field) => `plugin.json interface.${field}`;

  checkText(at("displayName"), ui.displayName, 30);
  checkText(at("shortDescription"), ui.shortDescription, 30);
  checkText(at("longDescription"), ui.longDescription, 4000, { singleLine: false });
  checkText(at("developerName"), ui.developerName, 80);
  if (/\b(mcp|mcp server|plugin)\s*$/i.test(ui.displayName ?? "")) errors.push(`${at("displayName")} must not end in "MCP", "MCP Server" or "Plugin"`);
  if (!CATEGORIES.includes(ui.category)) errors.push(`${at("category")} must be one of: ${CATEGORIES.join(", ")}`);

  const capabilities = ui.capabilities ?? [];
  if (!Array.isArray(capabilities) || capabilities.length > 20) errors.push(`${at("capabilities")} must be an array of at most 20`);
  else capabilities.forEach((c, i) => checkText(`${at("capabilities")}[${i}]`, c, 120));

  const prompts = ui.defaultPrompt === undefined ? [] : [ui.defaultPrompt].flat();
  if (prompts.length > 3) errors.push(`${at("defaultPrompt")}: at most 3`);
  prompts.forEach((p, i) => {
    checkText(`${at("defaultPrompt")}[${i}]`, p, 128);
    if (typeof p === "string" && /(^|\s)@\w/.test(p)) errors.push(`${at("defaultPrompt")}[${i}] must not contain an @mention`);
  });
  const normalized = prompts.map((p) => String(p).trim().replace(/\s+/g, " ").toLowerCase());
  if (new Set(normalized).size !== normalized.length) errors.push(`${at("defaultPrompt")} entries must be unique`);

  // All four are required when the plugin connects to a remote MCP server.
  for (const field of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]) {
    if (ui[field] === undefined) warnings.push(`${at(field)} is missing — the directory requires it before a plugin with an MCP server can be submitted`);
    else checkUrl(at(field), ui[field], 1024);
  }

  checkColor(at("brandColor"), ui.brandColor, "#FFFFFF");
  checkColor(at("brandColorDark"), ui.brandColorDark, "#212121");
  checkIcon(at("logo"), ui.logo, files, true);
  checkIcon(at("composerIcon"), ui.composerIcon, files, false);
  checkIcon(at("logoDark"), ui.logoDark, files, false);
  checkIcon(at("composerIconDark"), ui.composerIconDark, files, false);

  if (openai.onboardingSkill !== undefined && !files.has(String(openai.onboardingSkill).replace(/^\.\//, ""))) {
    errors.push(`plugin.json onboardingSkill points to ${openai.onboardingSkill}, which is not in the package`);
  }
  const review = openai.review ?? {};
  for (const field of ["test_credentials", "reviewer_instructions"]) {
    if (field in review) errors.push(`plugin.json review.${field} must be entered in the dashboard, not shipped in the ZIP`);
  }
}

// Reads the `key: value` lines of a SKILL.md frontmatter. Skills here only use plain one-line
// scalars; anything a YAML parser would read differently is reported and not guessed at.
function parseSkill(rel, text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") { errors.push(`${rel} must start with a "---" frontmatter line`); return null; }
  const end = lines.indexOf("---", 1);
  if (end === -1) { errors.push(`${rel}: the frontmatter is never closed`); return null; }
  const meta = {};
  for (const line of lines.slice(1, end)) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const match = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!match) { errors.push(`${rel}: cannot read the frontmatter line "${line}" — keep it to one-line "key: value" pairs`); continue; }
    let value = match[2].trim();
    const quoted = /^(".*"|'.*')$/.test(value);
    if (quoted) value = value.slice(1, -1);
    else if (/: | #|^[>|&*!%@`[{]/.test(value)) errors.push(`${rel}: quote the value of "${match[1]}" — unquoted, it is not the YAML string it looks like`);
    meta[match[1]] = value;
  }
  return { meta, body: lines.slice(end + 1).join("\n").trim() };
}

function checkSkills(manifest, files) {
  const names = new Map();
  const dirs = new Set();
  for (const rel of files.keys()) {
    if (!rel.startsWith("skills/")) continue;
    const parts = rel.split("/");
    if (parts.length === 2) { errors.push(`${rel} sits directly in skills/ and would be ignored — put it in a skill directory`); continue; }
    if (parts[1].startsWith(".")) errors.push(`skills/${parts[1]}: a skill directory must not be hidden`);
    if (parts.at(-1) === "SKILL.md" && parts.length > 3) errors.push(`${rel}: a skill must be a direct child of skills/`);
    dirs.add(parts[1]);
  }
  if (!dirs.size) errors.push("the package has no skills");

  for (const dir of [...dirs].sort()) {
    const rel = `skills/${dir}/SKILL.md`;
    if (!files.has(rel)) { errors.push(`${rel} is missing`); continue; }
    const skill = parseSkill(rel, files.get(rel).toString("utf8"));
    if (!skill) continue;
    const { name, description } = skill.meta;
    if (!name) errors.push(`${rel}: frontmatter "name" is required`);
    if (!description) errors.push(`${rel}: frontmatter "description" is required`);
    else if (description.length > 1024) errors.push(`${rel}: description is ${description.length} characters, the limit is 1024`);
    if (!skill.body) errors.push(`${rel}: the instructions after the frontmatter are empty`);
    if (name) {
      const identity = `${manifest.name}:${name}`;
      if (identity.length > 64) errors.push(`${rel}: "${identity}" is ${identity.length} characters, the limit is 64`);
      if (names.has(name)) errors.push(`${rel}: the skill name "${name}" is already used by ${names.get(name)}`);
      names.set(name, rel);
    }
  }
  return names.size;
}

function checkMcp(mcp, environment) {
  const servers = Object.entries(mcp.mcpServers ?? {});
  if (servers.length !== 1) errors.push(`mcp.json declares ${servers.length} servers — a plugin connects to exactly one`);
  for (const [name, server] of servers) {
    const at = `mcp.json mcpServers.${name}`;
    if (!server.type) errors.push(`${at}.type is required`);
    checkUrl(`${at}.url`, server.url, 2048);
    if (server.headers && Object.keys(server.headers).length) errors.push(`${at}.headers is not accepted — API keys and fixed bearer tokens are not supported`);
    const auth = server.extensions?.["com.openai"]?.auth;
    if (!["none", "oauth", "mixed"].includes(auth?.type)) { errors.push(`${at}: auth.type must be none, oauth or mixed`); continue; }
    if (auth.type === "none") continue;
    checkUrl(`${at} auth.authorizationUrl`, auth.authorizationUrl, 2048);
    checkUrl(`${at} auth.tokenUrl`, auth.tokenUrl, 2048);
    if (!["provided", "dcr", "cimd"].includes(auth.client?.mode)) errors.push(`${at}: auth.client.mode must be provided, dcr or cimd`);
    if (auth.client?.mode === "dcr") checkUrl(`${at} auth.registrationUrl`, auth.registrationUrl, 2048);
    if (auth.client?.mode === "provided" && !auth.client.clientId) errors.push(`${at}: auth.client.clientId is required with mode "provided"`);
    if ("clientSecret" in (auth.client ?? {})) errors.push(`${at}: a client secret must be entered in the dashboard, not shipped in the ZIP`);
  }
  if (environment !== "production") {
    warnings.push(`this package points at the ${environment} MCP server — only a production package can be submitted to the directory`);
  }
}

function checkArchive(files) {
  if (files.size > 5000) errors.push(`the archive has ${files.size} entries, the limit is 5000`);
  let total = 0;
  const seen = new Map();
  for (const [rel, data] of files) {
    total += data.length;
    if (data.length > 100 * MiB) errors.push(`${rel} is larger than 100 MiB`);
    const parts = rel.split("/");
    if (parts.length > 20) errors.push(`${rel} is nested deeper than 20 path segments`);
    if (parts.some((p) => p === "" || p === ".." || p !== p.trim()) || rel.includes("\\")) errors.push(`${rel} is not an acceptable archive path`);
    const key = rel.normalize("NFC").toLowerCase();
    if (seen.has(key)) errors.push(`${rel} and ${seen.get(key)} are the same path once case is ignored`);
    seen.set(key, rel);
  }
  if (total > 512 * MiB) errors.push("the archive is larger than 512 MiB uncompressed");
}

// ---------- zip ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Plain ZIP: no directory entries, no extra fields, every file dated 1980-01-01.
function zip(files) {
  const DOS_DATE = 0x0021;
  const UTF8 = 0x0800;
  const local = [];
  const central = [];
  let offset = 0;
  for (const rel of [...files.keys()].sort()) {
    const data = files.get(rel);
    const name = Buffer.from(rel, "utf8");
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const [method, body] = deflated.length < data.length ? [8, deflated] : [0, data];
    const crc = crc32(data);

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(UTF8, 6);
    header.writeUInt16LE(method, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(DOS_DATE, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    local.push(header, name, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 20, 4); // made on Unix, so the mode below is honoured
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(UTF8, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(0, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);

    offset += header.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

// ---------- main ----------

function main() {
  const args = parseArgs(process.argv.slice(2));
  const environment = fs.readFileSync(path.join(ROOT, "ENVIRONMENT"), "utf8").trim();

  const files = collect();
  if (!files.has("plugin.json") || !files.has("mcp.json")) return report();
  const manifest = transformManifest(files);
  const mcp = transformMcp(files);

  checkManifest(manifest, files);
  const skillCount = checkSkills(manifest, files);
  checkMcp(mcp, environment);
  checkArchive(files);
  if (errors.length) return report();

  const archive = zip(files);
  if (archive.length > 100 * 1000 * 1000) { errors.push("the ZIP is larger than 100 MB"); return report(); }

  const server = Object.values(mcp.mcpServers)[0];
  const summary = `${manifest.name} ${manifest.version}, ${skillCount} skills, MCP ${server.url}`;
  if (args.check) {
    report();
    console.log(`✓ ${summary}: ${files.size} files pass the ChatGPT package checks`);
    return;
  }
  const target = path.join(args.out, `${manifest.name}-chatgpt-${manifest.version}-${environment}.zip`);
  fs.mkdirSync(args.out, { recursive: true });
  fs.writeFileSync(target, archive);
  report();
  for (const rel of [...files.keys()].sort()) console.log(`  ${rel}`);
  console.log(`✓ ${summary}\n  ${path.relative(process.cwd(), target)} (${files.size} files, ${(archive.length / 1024).toFixed(1)} KiB)`);
}

function report() {
  for (const warning of warnings) console.error(`! ${warning}`);
  for (const error of errors) console.error(`✗ ${error}`);
  if (errors.length) process.exit(1);
}

try {
  main();
} catch (error) {
  console.error(`✗ ${error.message}`);
  process.exit(1);
}
