import { expect, type Page, type Request } from "@playwright/test";

/** The one request that never ends while a person is signed in: the live updates. */
const LIVE = "/api/v1/live";

/** Nothing on its way for this long means that the page has loaded what it needs. */
const QUIET_MS = 500;

interface Traffic {
  readonly onTheWay: Set<Request>;
  quietSince: number;
}

const traffic = new WeakMap<Page, Traffic>();

/** Counts the requests of a page. The test fixture calls this for every page. */
export function countRequests(page: Page): void {
  const state: Traffic = { onTheWay: new Set(), quietSince: Date.now() };
  traffic.set(page, state);
  const ended = (request: Request) => {
    state.onTheWay.delete(request);
    state.quietSince = Date.now();
  };
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === LIVE) return;
    state.onTheWay.add(request);
  });
  page.on("requestfinished", ended);
  page.on("requestfailed", ended);
}

/**
 * Waits until the page has loaded and nothing it asked for is on its way.
 * Playwright's own "networkidle" does the same, but it never comes here: the
 * live updates hold one request open for as long as somebody is signed in.
 */
export async function untilQuiet(page: Page): Promise<void> {
  const state = traffic.get(page);
  if (!state) {
    throw new Error(
      'The requests of this page are not counted. Import `test` from "../src/index.js", not from "@playwright/test".',
    );
  }
  await page.waitForLoadState("load");
  await expect
    .poll(
      () => ({
        onTheWay: [...state.onTheWay].map((request) => request.url()),
        quiet: Date.now() - state.quietSince >= QUIET_MS,
      }),
      { message: "the page should stop asking", intervals: [50] },
    )
    .toEqual({ onTheWay: [], quiet: true });
}
