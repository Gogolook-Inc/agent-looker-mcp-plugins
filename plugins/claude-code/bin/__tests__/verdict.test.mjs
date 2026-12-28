import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseVerdict, parseNotRun, parseAccountState, blockReason, unknownContext, warningContext, notRunContext,
  NOT_RUN_CODES, DEEP_SCAN_SECONDS,
  parseCredits, lowCreditsContext,
} from "../../lib/verdict.mjs";

const mcp = (...texts) => ({ result: { content: texts.map((text) => ({ type: "text", text })) } });
const json = (obj) => JSON.stringify(obj);

test("old backend shape (no status): boolean isSafe, string threats → analyzed", () => {
  assert.deepEqual(parseVerdict(mcp('SAFE: "u"', json({ url: "u", isSafe: true, threats: [] }))), {
    status: "analyzed", isSafe: true, level: "safe", threats: [], trustScore: null, reasons: [],
  });
  assert.deepEqual(parseVerdict(mcp(json({ url: "u", isSafe: false, threats: ["MALWARE", "SOCIAL_ENGINEERING"] }))), {
    status: "analyzed", isSafe: false, level: "unsafe", threats: ["MALWARE", "SOCIAL_ENGINEERING"], trustScore: null, reasons: [],
  });
});

test("oldest shape: threats as { threatType } objects are flattened", () => {
  const v = parseVerdict(mcp(json({ url: "u", isSafe: false, threats: [{ threatType: "MALWARE", platformType: "ANY" }, { nope: 1 }] })));
  assert.deepEqual(v.threats, ["MALWARE"]);
});

test("new backend: analyzed unsafe with trustScore and reasons (capped at 5)", () => {
  const reasons = ["r1", "r2", "r3", "r4", "r5", "r6"];
  const v = parseVerdict(mcp(json({ url: "u", status: "analyzed", isSafe: false, threats: ["PHISHING", "LOW_TRUST_SCORE"], trustScore: 1, reasons })));
  assert.deepEqual(v, { status: "analyzed", isSafe: false, level: "unsafe", threats: ["PHISHING", "LOW_TRUST_SCORE"], trustScore: 1, reasons: reasons.slice(0, 5) });
});

test("new backend: not_analyzed → isSafe null", () => {
  const v = parseVerdict(mcp("UNKNOWN: …", json({ url: "u", status: "not_analyzed", isSafe: null, threats: [], trustScore: null, reasons: [] })));
  assert.equal(v.status, "not_analyzed");
  assert.equal(v.isSafe, null);
  assert.equal(v.level, null);
});

test("new backend (NEO-509): level is read from the payload; warning keeps isSafe true", () => {
  const v = parseVerdict(mcp(json({ url: "u", status: "analyzed", isSafe: true, level: "warning", threats: ["MEDIUM_TRUST_SCORE"], trustScore: 36, reasons: ["r"] })));
  assert.deepEqual(v, { status: "analyzed", isSafe: true, level: "warning", threats: ["MEDIUM_TRUST_SCORE"], trustScore: 36, reasons: ["r"] });
  assert.equal(parseVerdict(mcp(json({ isSafe: false, level: "unsafe", threats: ["MALWARE"] }))).level, "unsafe");
  // an unknown level string falls back to the isSafe-derived one
  assert.equal(parseVerdict(mcp(json({ isSafe: true, level: "meh", threats: [] }))).level, "safe");
});

test("new backend: no_data → isSafe true", () => {
  const v = parseVerdict(mcp(json({ url: "u", status: "no_data", isSafe: true, threats: [], trustScore: null, reasons: [] })));
  assert.equal(v.status, "no_data");
  assert.equal(v.isSafe, true);
});

test("unknown status strings and junk fields fall back safely", () => {
  const v = parseVerdict(mcp(json({ url: "u", status: "weird", isSafe: "yes", threats: "MALWARE", trustScore: "1", reasons: "x" })));
  assert.deepEqual(v, { status: "analyzed", isSafe: null, level: null, threats: [], trustScore: null, reasons: [] });
});

test("non-JSON or JSON without isSafe → null (fail open upstream)", () => {
  assert.equal(parseVerdict(mcp("just text")), null);
  assert.equal(parseVerdict(mcp(json({ hello: 1 }))), null);
  assert.equal(parseVerdict({}), null);
  assert.equal(parseVerdict(undefined), null);
});

test("blockReason: first threat, first reason, trust score; degrades gracefully", () => {
  assert.equal(
    blockReason({ threats: ["PHISHING", "LOW_TRUST_SCORE"], reasons: ["This website has been reported for Phishing by IPQS", "other"], trustScore: 1 }),
    "URL blocked by safety check: PHISHING — This website has been reported for Phishing by IPQS (trust score 1/100)"
  );
  assert.equal(blockReason({ threats: ["MALWARE"], reasons: [], trustScore: null }), "URL blocked by safety check: MALWARE");
  assert.equal(blockReason({ threats: [], reasons: [], trustScore: null }), "URL blocked by safety check: UNSAFE");
});

test("unknownContext names the URL, deep_scan and the delay, and never the provider", () => {
  const text = unknownContext("https://x.test/p");
  assert.match(text, /"https:\/\/x\.test\/p"/);
  assert.match(text, /UNKNOWN/);
  assert.match(text, /deep_scan: true/);
  assert.ok(text.includes(DEEP_SCAN_SECONDS));
  assert.doesNotMatch(text.toLowerCase(), /scamadviser|google/);
});

test("warningContext names the URL, the score, WARNING, the caution rule and deep_scan; never the provider", () => {
  const text = warningContext("https://x.test/p", { trustScore: 36, reasons: ["High number of suspicious websites on this IP-address"] });
  assert.match(text, /"https:\/\/x\.test\/p" has a LOW trust score \(36\/100\) but no threat reports \(WARNING\)/);
  assert.match(text, /Reason given: High number of suspicious websites on this IP-address\./);
  assert.match(text, /do not enter credentials, download or run anything from it/);
  assert.match(text, /deep_scan: true/);
  assert.doesNotMatch(text.toLowerCase(), /scamadviser|google/);
});

test("warningContext degrades without a score or reasons", () => {
  const text = warningContext("https://x.test/", { trustScore: null, reasons: [] });
  assert.match(text, /has a LOW trust score but no threat reports \(WARNING\)\. You may read it/);
  assert.doesNotMatch(text, /Reason given/);
});

// ── The check did not run (NEO-644) ───────────────────────────────────────────

const DISABLED_TEXT =
  "TOOL_DISABLED: Agent Looker did not run check_url_safety — it is turned off for Acme Inc. Tell the user: check_url_safety is turned off for Acme Inc. Ask your admin (Amy, Ben) to turn it on in Settings > Tools: https://app.agentlooker.ai/dashboard/settings/tools";
const DISABLED = {
  code: "tool_disabled", reason: "turned_off", tool: "check_url_safety", switch: "check_url_safety",
  scope: "organization", role: "member", organizationName: "Acme Inc.",
  contacts: [{ name: "Amy", role: "owner" }, { name: "Ben", role: "admin" }],
  settingsUrl: "https://app.agentlooker.ai/dashboard/settings/tools",
  message: "check_url_safety is turned off for Acme Inc. Ask your admin (Amy, Ben) to turn it on in Settings > Tools: https://app.agentlooker.ai/dashboard/settings/tools",
};
const USAGE_URL = "https://app.agentlooker.ai/dashboard/settings/usage";
const QUOTA = {
  code: "quota_exceeded", reason: "wallet_empty", required: 3, available: 0, scope: "organization", role: "owner",
  organizationName: "Acme Inc.", resetsAt: null, purchaseUrl: "https://app.agentlooker.ai/pricing", contacts: [],
  dashboardUrl: USAGE_URL, message: "Acme Inc. is out of credits. Buy credits: https://app.agentlooker.ai/pricing",
};
const RATE = {
  code: "rate_limited", scope: "organization", limit: { perMinute: 600, perHour: 20000 }, retryAfterSeconds: 37,
  dashboardUrl: USAGE_URL, message: "Acme Inc. has sent too many requests. Retry after 37 seconds.",
};
// A personal account (the Free plan): the allowance resets by itself, and there is nothing to buy and nobody to ask.
const PERSONAL_QUOTA = {
  code: "quota_exceeded", reason: "plan_exhausted", required: 3, available: 0, scope: "personal", role: null,
  organizationName: null, resetsAt: "2027-01-11T16:00:00.000Z", purchaseUrl: null, contacts: [],
  dashboardUrl: USAGE_URL, message: "You've used all your credits for this period. Resets 2027-01-12.",
};
const PERSONAL_RATE = {
  code: "rate_limited", scope: "personal", limit: { perMinute: 20, perHour: 300 }, retryAfterSeconds: 49,
  dashboardUrl: USAGE_URL, message: "You have sent too many requests. Retry after 49 seconds.",
};
const plain = { reason: null, retryAfterSeconds: null, resetsAt: null, detailsUrl: null };

test("tool_disabled is recognised by its code, and is not a verdict", () => {
  const result = mcp(DISABLED_TEXT, json(DISABLED));
  assert.deepEqual(parseNotRun(result), {
    ...plain, code: "tool_disabled", tool: "check_url_safety", reason: "turned_off", message: DISABLED.message,
  });
  assert.equal(parseVerdict(result), null);
});

test("tool_disabled: not_in_contract is kept; any other reason reads as turned_off", () => {
  const message = "check_text_safety is not included in Acme Inc.'s contract. Contact Agent Looker to add it.";
  assert.deepEqual(
    parseNotRun(mcp("TOOL_DISABLED: …", json({ ...DISABLED, reason: "not_in_contract", tool: "check_text_safety", message }))),
    { ...plain, code: "tool_disabled", tool: "check_text_safety", reason: "not_in_contract", message },
  );
  assert.equal(parseNotRun(mcp(json({ code: "tool_disabled", reason: "something_new" }))).reason, "turned_off");
});

test("a missing or junk message is null; a long or multi-line one is flattened and capped", () => {
  assert.deepEqual(parseNotRun(mcp(json({ code: "tool_disabled" }))), {
    ...plain, code: "tool_disabled", tool: null, reason: "turned_off", message: null,
  });
  assert.equal(parseNotRun(mcp(json({ code: "tool_disabled", message: 42 }))).message, null);
  const long = parseNotRun(mcp(json({ code: "quota_exceeded", message: `line one\n\nline two ${"x".repeat(900)}` }))).message;
  assert.ok(long.startsWith("line one line two x"));
  assert.equal(long.length, 500);
});

test("quota_exceeded is recognised by its code: the message and the usage page are kept, and it is not a verdict", () => {
  const result = mcp("QUOTA_EXCEEDED: Agent Looker did not run this check — …", json(QUOTA));
  assert.deepEqual(parseNotRun(result), {
    ...plain, code: "quota_exceeded", tool: null, message: QUOTA.message, detailsUrl: USAGE_URL,
  });
  assert.equal(parseVerdict(result), null);
  // `reason` belongs to tool_disabled; the quota reasons are left to the backend message.
  assert.equal(parseNotRun(mcp(json({ ...QUOTA, reason: "member_limit_reached" }))).reason, null);
});

test("quota_exceeded on a personal plan: the reset time is kept, as UTC; anything that is not a time is dropped", () => {
  assert.deepEqual(parseNotRun(mcp("QUOTA_EXCEEDED: …", json(PERSONAL_QUOTA))), {
    ...plain, code: "quota_exceeded", tool: null, message: PERSONAL_QUOTA.message, resetsAt: "2027-01-11T16:00:00.000Z", detailsUrl: USAGE_URL,
  });
  assert.equal(parseNotRun(mcp(json({ ...PERSONAL_QUOTA, resetsAt: "2027-01-12T00:00:00+08:00" }))).resetsAt, "2027-01-11T16:00:00.000Z");
  for (const junk of [null, "", "soon", 1799999999, {}]) {
    assert.equal(parseNotRun(mcp(json({ ...PERSONAL_QUOTA, resetsAt: junk }))).resetsAt, null);
  }
  // Only quota_exceeded resets; a time sent with another code is ignored.
  assert.equal(parseNotRun(mcp(json({ ...PERSONAL_RATE, resetsAt: PERSONAL_QUOTA.resetsAt }))).resetsAt, null);
});

test("rate_limited is recognised by its code, with the wait in whole seconds", () => {
  const result = mcp("RATE_LIMITED: Agent Looker did not run this check — …", json(RATE));
  assert.deepEqual(parseNotRun(result), {
    ...plain, code: "rate_limited", tool: null, message: RATE.message, retryAfterSeconds: 37, detailsUrl: USAGE_URL,
  });
  assert.equal(parseNotRun(mcp(json({ ...RATE, retryAfterSeconds: 0.2 }))).retryAfterSeconds, 1);
  for (const junk of [0, -5, "37", null, Infinity]) {
    assert.equal(parseNotRun(mcp(json({ code: "rate_limited", retryAfterSeconds: junk }))).retryAfterSeconds, null);
  }
});

test("the usage page is kept only when it is a plain http(s) address", () => {
  for (const junk of ["javascript:alert(1)", "https://a.test/ and then some", 42, `https://a.test/${"x".repeat(400)}`]) {
    assert.equal(parseNotRun(mcp(json({ code: "quota_exceeded", dashboardUrl: junk }))).detailsUrl, null);
  }
  assert.equal(parseNotRun(mcp(json({ ...DISABLED, dashboardUrl: USAGE_URL }))).detailsUrl, null);
});

test("verdicts, error texts and codes this version does not know are not a not-run answer", () => {
  assert.equal(parseNotRun(mcp('SAFE: "u"', json({ url: "u", isSafe: true, threats: [] }))), null);
  assert.equal(parseNotRun(mcp(json({ action: "ALLOW" }))), null);
  assert.equal(parseNotRun(mcp(json({ action: "UNKNOWN" }))), null);
  assert.equal(parseNotRun(mcp(json({ code: "something_new", message: "…" }))), null);
  assert.equal(parseNotRun(mcp("Error: Agent Looker hit an internal error and could not complete check_url_safety. Try again in a moment. (ref: err_1a2b3c4d)")), null);
  assert.equal(parseNotRun(undefined), null);
});

test("HTTP 401: the four account states are read from the body, then from WWW-Authenticate", () => {
  for (const code of ["account_removed", "membership_pending", "membership_declined", "organization_suspended"]) {
    const fromBody = parseAccountState(401, json({ error: "invalid_token", error_description: code }));
    assert.equal(fromBody.code, code);
    assert.ok(fromBody.message.length > 20);
    assert.deepEqual({ ...fromBody, code: null, message: null }, { ...plain, code: null, tool: null, message: null });
    const header = `Bearer error="invalid_token", error_description="${code}", resource_metadata="https://mcp.test/.well-known/oauth-protected-resource"`;
    assert.equal(parseAccountState(401, "", header).code, code);
    assert.ok(NOT_RUN_CODES.includes(code));
  }
});

test("HTTP 401 without a known state, or any other status, is an ordinary failure", () => {
  assert.equal(parseAccountState(401, json({ error: "invalid_token" })), null);
  assert.equal(parseAccountState(401, json({ error: "invalid_token", error_description: "The access token expired" })), null);
  assert.equal(parseAccountState(401, json({ error_description: "toString" })), null);
  assert.equal(parseAccountState(401, "not json", 'Bearer error="invalid_token"'), null);
  assert.equal(parseAccountState(401, undefined, undefined), null);
  assert.equal(parseAccountState(200, json({ error_description: "account_removed" })), null);
  assert.equal(parseAccountState(403, json({ error_description: "account_removed" })), null);
});

test("NOT_RUN_CODES lists every code a note can be given for", () => {
  assert.deepEqual(NOT_RUN_CODES, [
    "tool_disabled", "quota_exceeded", "rate_limited",
    "account_removed", "membership_pending", "membership_declined", "organization_suspended",
  ]);
});

test("notRunContext, tool_disabled (URL check): says what is skipped, relays the message, forbids retrying, never calls it unsafe", () => {
  const text = notRunContext("check_url_safety", parseNotRun(mcp(json(DISABLED))));
  assert.match(text, /^Agent Looker: check_url_safety is turned off, so URLs are not being checked before WebFetch\./);
  // The message comes last: nothing may follow the settings address that ends it.
  assert.ok(text.endsWith(`Tell the user once, unless you already have in this session: ${DISABLED.message}`));
  assert.match(text, /not a verdict and not an error: nothing was found unsafe/);
  assert.match(text, /Do not call check_url_safety again in this session unless the user says it is back on/);
  assert.match(text, /treating URLs and fetched content as unchecked/);
  assert.doesNotMatch(text, /flagged as unsafe|blocked by safety check|MUST NOT/);
});

test("notRunContext, tool_disabled (text scan, not in contract): names the scan and the contract, without a settings hint of its own", () => {
  const message = "check_text_safety is not included in Acme Inc.'s contract. Ask your admin (Amy, Ben) about it.";
  const text = notRunContext("check_text_safety", { ...plain, code: "tool_disabled", tool: "check_text_safety", reason: "not_in_contract", message });
  assert.match(text, /^Agent Looker: check_text_safety is not included in the organization contract, so content from WebFetch and WebSearch is not being scanned\./);
  assert.ok(text.includes(message));
  assert.doesNotMatch(text, /Settings|turn it on/);
});

test("notRunContext, tool_disabled without a backend message still tells Claude what to say, using the hook's own tool name", () => {
  const text = notRunContext("check_text_safety", { ...plain, code: "tool_disabled", tool: null, reason: "turned_off", message: null });
  assert.match(text, /^Agent Looker: check_text_safety is turned off, so content from WebFetch and WebSearch is not being scanned\./);
  assert.match(text, /Tell the user once, unless you already have in this session, that check_text_safety is turned off\./);
});

test("notRunContext, quota_exceeded: not a verdict, no retry until credits are back, usage page and message passed on", () => {
  const text = notRunContext("check_url_safety", parseNotRun(mcp(json(QUOTA))));
  assert.match(text, /^Agent Looker: check_url_safety did not run because the credits for it are used up \(QUOTA_EXCEEDED\), so URLs are not being checked before WebFetch\./);
  assert.match(text, /This is not a verdict: nothing was checked, nothing was found unsafe, and the request was not blocked\./);
  assert.match(text, /Do not call check_url_safety again in this session until the user says credits are available again/);
  assert.match(text, /treating URLs and fetched content as unchecked/);
  assert.ok(text.includes(`The usage page is ${USAGE_URL} (pass it on with the message). `));
  // The message comes last: it can end with the address of the pricing page.
  assert.ok(text.endsWith(`Tell the user once, unless you already have in this session: ${QUOTA.message}`));
  assert.doesNotMatch(text, /turned off|a setting|flagged as unsafe|blocked by safety check|MUST NOT/);
});

test("notRunContext, quota_exceeded on a personal plan: the tool may be called again once the limit has reset, and nothing is said about buying", () => {
  const text = notRunContext("check_url_safety", parseNotRun(mcp(json(PERSONAL_QUOTA))));
  assert.match(text, /^Agent Looker: check_url_safety did not run because the credits for it are used up \(QUOTA_EXCEEDED\)/);
  assert.match(text, /Do not call check_url_safety again in this session until the user says credits are available again, or until the limit has reset at 2027-01-11T16:00:00\.000Z, and do not look for another way to run the check\./);
  assert.ok(text.includes(`The usage page is ${USAGE_URL} (pass it on with the message). `));
  assert.ok(text.endsWith(`Tell the user once, unless you already have in this session: ${PERSONAL_QUOTA.message}`));
  assert.doesNotMatch(text, /buy|pricing|admin|flagged as unsafe|MUST NOT/i);
  // Without a reset time the sentence is the one an organization gets.
  const none = notRunContext("check_url_safety", parseNotRun(mcp(json({ ...PERSONAL_QUOTA, resetsAt: null }))));
  assert.match(none, /until the user says credits are available again, and do not look/);
});

test("notRunContext, rate_limited on a personal account: the same note, with the account's own message", () => {
  const text = notRunContext("check_text_safety", parseNotRun(mcp(json(PERSONAL_RATE))));
  assert.match(text, /Do not call check_text_safety again for about 49 seconds/);
  assert.ok(text.endsWith(`Tell the user once, unless you already have in this session: ${PERSONAL_RATE.message}`));
  assert.doesNotMatch(text, /limit has reset/);
});

test("notRunContext, rate_limited: says how long to wait before calling the tool again", () => {
  const text = notRunContext("check_text_safety", parseNotRun(mcp(json(RATE))));
  assert.match(text, /^Agent Looker: check_text_safety did not run because too many requests were sent \(RATE_LIMITED\), so content from WebFetch and WebSearch is not being scanned\./);
  assert.match(text, /Do not call check_text_safety again for about 37 seconds, and do not look for another way to run the check\./);
  assert.ok(text.endsWith(`Tell the user once, unless you already have in this session: ${RATE.message}`));
  assert.doesNotMatch(text, /flagged as unsafe|MUST NOT/);
});

test("notRunContext without a backend message or a wait still says what to tell the user", () => {
  const quota = notRunContext("check_url_safety", parseNotRun(mcp(json({ code: "quota_exceeded" }))));
  assert.ok(quota.endsWith("Tell the user once, unless you already have in this session, that Agent Looker is out of credits, so its checks are not running."));
  assert.doesNotMatch(quota, /usage page/);
  const rate = notRunContext("check_url_safety", parseNotRun(mcp(json({ code: "rate_limited" }))));
  assert.match(rate, /Do not call check_url_safety again for a moment/);
  assert.ok(rate.endsWith("that Agent Looker is rate limited, and that its checks resume in a moment."));
});

test("notRunContext, account refused: names the state and passes on what the user can do", () => {
  const state = parseAccountState(401, json({ error: "invalid_token", error_description: "organization_suspended" }));
  const text = notRunContext("check_url_safety", state);
  assert.match(text, /^Agent Looker: check_url_safety did not run because Agent Looker refused this account \(organization_suspended\), so URLs are not being checked before WebFetch\./);
  assert.match(text, /Do not call check_url_safety again in this session until the user says the account works again/);
  assert.ok(text.endsWith("The Agent Looker organization is suspended. Contact Agent Looker; the checks resume once it is active again."));
  assert.doesNotMatch(text, /flagged as unsafe|blocked by safety check|MUST NOT/);
});

// ── The allowance in a result that ran (NEO-653) ─────────────────────────────

const ran = (billing) => ({ result: { content: [
  { type: "text", text: "SAFE" },
  { type: "text", text: JSON.stringify({ url: "u", isSafe: true, billing }) },
] } });
const billing = (over = {}) => ({
  creditsCharged: 3, cached: false, analysis: "quick", scope: "personal",
  remaining: 150, monthlyLimit: 200, usedThisMonth: 50, resetsAt: "2027-01-12T00:00:00+08:00", ...over,
});

test("parseCredits: a personal account's allowance; low at a tenth or less, not at 0", () => {
  assert.deepEqual(parseCredits(ran(billing())), { remaining: 150, limit: 200, resetsAt: "2027-01-11T16:00:00.000Z", low: false });
  assert.equal(parseCredits(ran(billing({ remaining: 21, usedThisMonth: 179 }))).low, false);
  assert.equal(parseCredits(ran(billing({ remaining: 20, usedThisMonth: 180 }))).low, true);
  assert.equal(parseCredits(ran(billing({ remaining: 1, usedThisMonth: 199 }))).low, true);
  assert.equal(parseCredits(ran(billing({ remaining: 0, usedThisMonth: 200 }))).low, false);
});

test("parseCredits: a member with a monthly limit sends no `remaining`; it is the limit less what is used", () => {
  const member = billing({ scope: "organization", remaining: null, monthlyLimit: 1000, usedThisMonth: 950 });
  assert.deepEqual(parseCredits(ran(member)), { remaining: 50, limit: 1000, resetsAt: "2027-01-11T16:00:00.000Z", low: true });
  assert.equal(parseCredits(ran({ ...member, usedThisMonth: 1200 })).remaining, 0);
});

test("parseCredits: no allowance to compare with → null (a wallet, a shared wallet, numbers off, no billing block)", () => {
  assert.equal(parseCredits(ran(billing({ scope: "organization", remaining: 5, monthlyLimit: null, usedThisMonth: null, resetsAt: null }))), null);
  assert.equal(parseCredits(ran(billing({ remaining: null, monthlyLimit: null, usedThisMonth: null, resetsAt: null }))), null);
  assert.equal(parseCredits(ran(billing({ monthlyLimit: 0, usedThisMonth: 0, remaining: 0 }))), null);
  assert.equal(parseCredits(ran(billing({ monthlyLimit: "200" }))), null);
  assert.equal(parseCredits(ran(undefined)), null);
  assert.equal(parseCredits({ result: { content: [{ type: "text", text: "not json" }] } }), null);
});

test("lowCreditsContext: what is left, the reset time, the usage page; a notice, not a verdict", () => {
  const text = lowCreditsContext({ remaining: 17, limit: 200, resetsAt: "2027-01-11T16:00:00.000Z", low: true }, "https://app.example/dashboard/settings/usage");
  assert.match(text, /^Agent Looker: this account is running low on credits for the checks: 17 of 200 left for this period, and the allowance resets at 2027-01-11T16:00:00\.000Z\./);
  assert.match(text, /the check ran and its result stands, and nothing was blocked/);
  assert.match(text, /Tell the user once in this session, unless you already have/);
  assert.ok(text.includes("https://app.example/dashboard/settings/usage"));
  assert.doesNotMatch(text, /flagged as unsafe|blocked by safety check|MUST NOT|buy/i);
  assert.doesNotMatch(lowCreditsContext({ remaining: 17, limit: 200, resetsAt: null, low: true }, "u"), /resets at/);
});
