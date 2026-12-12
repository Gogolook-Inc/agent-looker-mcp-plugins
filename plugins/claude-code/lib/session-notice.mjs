/**
 * "Say it once per session" for the hooks.
 *
 * Every hook run is its own process, so what has already been said to Claude in a session is kept
 * as empty marker files under the system temp directory, one per session and notice key. Creating
 * the marker is the test: the first caller creates it, later callers find it there.
 *
 * Without a session id, or when the marker cannot be written, the answer is "not said yet":
 * repeating a notice is better than never giving it.
 */

import fs from "fs";
import os from "os";
import path from "path";

export const NOTICE_DIR = path.join(os.tmpdir(), "agent-looker-claude-code");

const safe = (value) => String(value).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100);

function markerPath(sessionId, key, dir) {
  if (typeof sessionId !== "string" || !sessionId) return null;
  return path.join(dir, `notice-${safe(sessionId)}-${safe(key)}`);
}

/** True the first time `key` comes up in this session, false once it has been recorded. */
export function firstNotice(sessionId, key, dir = NOTICE_DIR) {
  const marker = markerPath(sessionId, key, dir);
  if (!marker) return true;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(marker, "", { flag: "wx" });
    return true;
  } catch (err) {
    return err?.code !== "EEXIST";
  }
}

/** Forgets `key` for this session, so the notice is given again if its cause comes back. */
export function clearNotice(sessionId, key, dir = NOTICE_DIR) {
  const marker = markerPath(sessionId, key, dir);
  if (!marker) return;
  try {
    fs.unlinkSync(marker);
  } catch {
    // nothing recorded, or the directory is gone
  }
}

/** `clearNotice` for every key in `keys`. */
export function clearNotices(sessionId, keys, dir = NOTICE_DIR) {
  for (const key of keys) clearNotice(sessionId, key, dir);
}
