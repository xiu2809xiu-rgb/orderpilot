// Says from outside whether the live demo went back to its sample data last night
// (#731, ADR 0126), because a server on which nothing ran says nothing by itself:
//
//   node scripts/deploy/check-demo-reset.mjs https://orderpilotapp.com
//
// The API tells everybody when the last reset was (GET /auth/options). A reset
// never runs without the backup before it, so this is a check of the backup too.
// Plain Node with no dependencies, so the workflow needs no install.

import { pathToFileURL } from "node:url";

const MINUTE = 60_000;

/** 19:00 UTC is 03:00 in Singapore. The backup starts half an hour later. */
const NIGHT_STARTS_UTC = 19;

/** The backup may wait half an hour for a release to end. */
const OVER_AFTER = 70 * MINUTE;

const TRIES = 6;
const BETWEEN_TRIES = 20_000;

const singapore = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  dateStyle: "medium",
  timeStyle: "short",
});

/**
 * The start of the last night whose reset must be over by now. The age of the
 * last reset alone would not do: after a missed night it is still under 25 hours.
 *
 * @param {Date} now
 * @returns {Date}
 */
export function lastNight(now) {
  const night = new Date(now);
  night.setUTCHours(NIGHT_STARTS_UTC, 0, 0, 0);
  while (now.getTime() - night.getTime() < OVER_AFTER) {
    night.setUTCDate(night.getUTCDate() - 1);
  }
  return night;
}

/**
 * @param {unknown} resetAt What the API says: an ISO time, or nothing.
 * @param {Date} now
 * @returns {{ fine: boolean, words: string }}
 */
export function judge(resetAt, now) {
  const at = typeof resetAt === "string" ? new Date(resetAt) : null;
  if (at === null || Number.isNaN(at.getTime())) {
    return { fine: false, words: "The demo has never been reset." };
  }
  const night = lastNight(now);
  const last = `The demo was last reset on ${singapore.format(at)} in Singapore.`;
  return at >= night
    ? { fine: true, words: last }
    : {
        fine: false,
        words: `${last} Nothing since ${singapore.format(night)}: that night has no reset, and maybe no backup.`,
      };
}

/**
 * Asks the site, and again when it does not answer: the server restarts itself
 * at night when an update needs it.
 *
 * @param {string} base
 * @param {{ get: (url: string) => Promise<Response>, wait: (ms: number) => Promise<unknown>, now: () => Date }} world
 * @returns {Promise<{ fine: boolean, words: string }>}
 */
export async function check(base, { get, wait, now }) {
  const url = `${base.replace(/\/+$/, "")}/api/v1/auth/options`;
  let problem = "";
  for (let tried = 0; tried < TRIES; tried += 1) {
    if (tried > 0) await wait(BETWEEN_TRIES);
    try {
      const answer = await get(url);
      if (answer.ok) {
        const body = /** @type {{ data?: { demoResetAt?: unknown } }} */ (
          await answer.json()
        );
        return judge(body.data?.demoResetAt, now());
      }
      problem = `it answered ${String(answer.status)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
  }
  return { fine: false, words: `${url} cannot be read: ${problem}.` };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const base = process.argv[2];
  if (base === undefined) {
    console.error("Usage: check-demo-reset.mjs <address of the live site>");
    process.exit(2);
  }
  const { fine, words } = await check(base, {
    get: (url) => fetch(url, { signal: AbortSignal.timeout(15_000) }),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
  });
  if (!fine) {
    console.error(
      `${words} Where to look: docs/deploy.md, "The demo starts fresh every night".`,
    );
    process.exit(1);
  }
  console.log(words);
}
