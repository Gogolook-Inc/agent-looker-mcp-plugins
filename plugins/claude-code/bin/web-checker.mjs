#!/usr/bin/env node
/**
 * web-checker hook (PreToolUse)
 * Calls the Agent Looker MCP server to check URL safety before WebFetch.
 * Reads the Claude Code hook JSON payload from stdin; writes a hook decision to stdout.
 *
 *   SAFE / no data      → allow
 *   WARNING (low trust score, no threat reports) → allow, and inject additionalContext telling
 *                         Claude to read with caution (no credentials, downloads or code from it)
 *   UNSAFE              → deny, reason = first threat + first provider reason + trust score
 *   UNKNOWN (not in the trust cache) → allow, and inject additionalContext telling Claude the
 *                         URL is unverified and how to request a full analysis (deep_scan: true,
 *                         10–25 s). The hook never deep-scans itself; Claude decides.
 *   The check did not run, and the backend says why → allow (as for any check that cannot run);
 *                         the first time in a session, inject additionalContext telling Claude that
 *                         URLs are not being checked and what to tell the user. Never a verdict.
 *                           TOOL_DISABLED   check_url_safety is turned off, or not in the contract
 *                           QUOTA_EXCEEDED  the credits for the check are used up
 *                           RATE_LIMITED    too many requests
 *                           HTTP 401 account_removed / membership_pending / membership_declined /
 *                                           organization_suspended
 *   Any other failure (network, a rejected token, HTTP 413 or 429, an `isError` result such as
 *                         an internal error or an input over the length limit) → allow (fail open),
 *                         as before
 */

import http from "http";
import https from "https";
import fs from "fs";
import { URL } from "url";
import { CLIENT_NAME, CLIENT_VERSION } from "../lib/client-info.mjs";
import { MCP_URL, MCP_TOKEN } from "../lib/config.mjs";
import {
  NOT_RUN_CODES, parseVerdict, parseNotRun, parseAccountState, blockReason, unknownContext, warningContext, notRunContext,
} from "../lib/verdict.mjs";
import { firstNotice, clearNotices } from "../lib/session-notice.mjs";
import { lowCreditsNotice } from "../lib/low-credits.mjs";

// ── HTTP helper ───────────────────────────────────────────────────────────────

function request(urlStr, options, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const lib = parsed.protocol === "https:" ? https : http;
    const req = lib.request(urlStr, options, (res) => {
      const sessionId = res.headers["mcp-session-id"] ?? null;
      let raw = "";
      res.on("data", (chunk) => (raw += chunk));
      res.on("end", () => resolve({
        status: res.statusCode, sessionId, body: raw, wwwAuthenticate: res.headers["www-authenticate"] ?? "",
      }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

function parseSSE(raw) {
  for (const line of raw.split("\n")) {
    if (line.startsWith("data:")) {
      return JSON.parse(line.slice(5).trim());
    }
  }
  throw new Error("No data line in SSE response");
}

// ── MCP call ──────────────────────────────────────────────────────────────────

const TOOL = "check_url_safety";
const noticeKey = (code) => `${TOOL}:${code}`;

/** Thrown when the backend refuses the account before any tool runs (HTTP 401 with a known state). */
class AccountRefused extends Error {
  constructor(state) {
    super(`account refused (${state.code})`);
    this.state = state;
  }
}

async function checkUrl(url) {
  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "Authorization": `Bearer ${MCP_TOKEN}`,
  };

  const initBody = JSON.stringify({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
    },
  });

  const init = await request(MCP_URL, { method: "POST", headers }, initBody);
  const refused = parseAccountState(init.status, init.body, init.wwwAuthenticate);
  if (refused) throw new AccountRefused(refused);
  if (!init.sessionId) throw new Error(`No session ID from MCP server (HTTP ${init.status})`);

  const callHeaders = { ...headers, "mcp-session-id": init.sessionId };
  const callBody = JSON.stringify({
    jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: TOOL, arguments: { url } },
  });

  const result = await request(MCP_URL, { method: "POST", headers: callHeaders }, callBody);
  const data = parseSSE(result.body);

  request(MCP_URL, { method: "DELETE", headers: callHeaders }, null).catch(() => {});

  return data;
}

// ── Hook output ───────────────────────────────────────────────────────────────

const allow = () => console.log(JSON.stringify({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" },
}));

/** Allow the fetch but add a note for Claude (unverified or low-trust URL; same field the Cowork hooks use). */
const allowWithContext = (additionalContext) => console.log(JSON.stringify({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", additionalContext },
}));

const block = (reason) => console.log(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: reason,
  },
}));

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  let data;
  try {
    const stdin = fs.readFileSync(process.stdin.fd, "utf8");
    data = JSON.parse(stdin);
  } catch {
    allow(); return;
  }

  const toolName = data.tool_name ?? "";
  const input = data.tool_input ?? {};

  if (toolName !== "WebFetch") { allow(); return; }

  const url = input.url ?? "";
  if (!url) { allow(); return; }

  const sessionId = data.session_id ?? "";

  /** The check did not run: allow, and say why the first time it happens in this session. */
  const allowUnchecked = (notRun) => {
    if (firstNotice(sessionId, noticeKey(notRun.code))) allowWithContext(notRunContext(TOOL, notRun));
    else allow();
  };

  try {
    const result = await checkUrl(url);
    const notRun = parseNotRun(result);
    if (notRun) { allowUnchecked(notRun); return; }          // turned off, out of credits or rate limited
    const verdict = parseVerdict(result);
    if (!verdict) { allow(); return; }                       // no JSON verdict in the reply
    clearNotices(sessionId, NOT_RUN_CODES.map(noticeKey));   // the check runs (again)
    if (verdict.isSafe === false) { block(blockReason(verdict)); return; }
    // The check ran: when the account's credits are running low, say so once, after any other note.
    const low = lowCreditsNotice(sessionId, result);
    const notes = (...texts) => texts.filter(Boolean).join("\n\n");
    if (verdict.level === "warning") { allowWithContext(notes(warningContext(url, verdict), low)); return; } // low trust score, no reports
    if (verdict.isSafe === true) {                           // analyzed and clean, or no data
      if (low) allowWithContext(low); else allow();
      return;
    }
    allowWithContext(notes(unknownContext(url), low));       // not analyzed: Claude decides about deep_scan
  } catch (err) {
    if (err instanceof AccountRefused) { allowUnchecked(err.state); return; }
    process.stderr.write(`[web-checker] MCP check failed: ${err.message}\n`);
    allow(); // fail open
  }
}

main();
