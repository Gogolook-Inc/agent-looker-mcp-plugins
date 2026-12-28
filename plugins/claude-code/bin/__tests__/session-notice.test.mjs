import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { firstNotice, clearNotice, clearNotices } from "../../lib/session-notice.mjs";

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "agent-looker-notice-test-"));

test("firstNotice is true once per session and key", () => {
  const dir = tmpDir();
  assert.equal(firstNotice("session-a", "check_url_safety", dir), true);
  assert.equal(firstNotice("session-a", "check_url_safety", dir), false);
  assert.equal(firstNotice("session-a", "check_text_safety", dir), true);
  assert.equal(firstNotice("session-b", "check_url_safety", dir), true);
});

test("clearNotice forgets one key; clearing what was never recorded is harmless", () => {
  const dir = tmpDir();
  firstNotice("session-a", "check_url_safety", dir);
  firstNotice("session-a", "check_text_safety", dir);
  clearNotice("session-a", "check_url_safety", dir);
  clearNotice("session-a", "never-recorded", dir);
  clearNotice("session-a", "check_url_safety", path.join(dir, "missing"));
  assert.equal(firstNotice("session-a", "check_url_safety", dir), true);
  assert.equal(firstNotice("session-a", "check_text_safety", dir), false);
});

test("clearNotices forgets every key it is given and leaves the others", () => {
  const dir = tmpDir();
  for (const key of ["check_url_safety:tool_disabled", "check_url_safety:quota_exceeded", "check_text_safety:quota_exceeded"]) {
    firstNotice("session-a", key, dir);
  }
  clearNotices("session-a", ["check_url_safety:tool_disabled", "check_url_safety:quota_exceeded", "check_url_safety:rate_limited"], dir);
  assert.equal(firstNotice("session-a", "check_url_safety:tool_disabled", dir), true);
  assert.equal(firstNotice("session-a", "check_url_safety:quota_exceeded", dir), true);
  assert.equal(firstNotice("session-a", "check_text_safety:quota_exceeded", dir), false);
});

test("the directory is created on demand, and odd session ids cannot leave it", () => {
  const dir = path.join(tmpDir(), "nested", "dir");
  assert.equal(firstNotice("../../etc/passwd", "check_url_safety", dir), true);
  assert.equal(firstNotice("../../etc/passwd", "check_url_safety", dir), false);
  assert.deepEqual(fs.readdirSync(dir), ["notice-______etc_passwd-check_url_safety"]);
});

test("without a session id, or when the marker cannot be written, the answer is 'not said yet'", () => {
  const dir = tmpDir();
  assert.equal(firstNotice("", "check_url_safety", dir), true);
  assert.equal(firstNotice(undefined, "check_url_safety", dir), true);
  assert.deepEqual(fs.readdirSync(dir), []);

  const file = path.join(dir, "a-file");
  fs.writeFileSync(file, "");
  assert.equal(firstNotice("session-a", "check_url_safety", path.join(file, "below-a-file")), true);
  assert.equal(firstNotice("session-a", "check_url_safety", path.join(file, "below-a-file")), true);
});
