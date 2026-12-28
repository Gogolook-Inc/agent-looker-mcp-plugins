/**
 * The "credits are running low" notice of the two hooks (NEO-653).
 *
 * A check that ran reports the account's allowance. When a tenth of it or less is left, the hooks
 * say so once per session; the check itself and what the hook decides are not affected.
 */

import { DASHBOARD_URL } from "./config.mjs";
import { firstNotice, clearNotice } from "./session-notice.mjs";
import { LOW_CREDITS_KEY, parseCredits, lowCreditsContext } from "./verdict.mjs";

export const USAGE_URL = `${DASHBOARD_URL.replace(/\/+$/, "")}/settings/usage`;

/**
 * The notice for this result, or "" when there is nothing to say: the allowance is not low, the
 * account has none, or this session has heard it. Back above the threshold (a reset, a larger
 * allowance) the marker is dropped, so the session hears it again if the credits run low again.
 */
export function lowCreditsNotice(sessionId, mcpResult, dir) {
  const credits = parseCredits(mcpResult);
  if (!credits) return "";
  if (!credits.low) {
    if (credits.remaining > 0) clearNotice(sessionId, LOW_CREDITS_KEY, dir);
    return "";
  }
  return firstNotice(sessionId, LOW_CREDITS_KEY, dir) ? lowCreditsContext(credits, USAGE_URL) : "";
}
