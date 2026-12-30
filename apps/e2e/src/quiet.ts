import { expect, type Page, type Request } from "@playwright/test";

/** The one request that never ends while a person is signed in: the live updates. */
const LIVE = "/api/v1/live";

/** Nothing on its way for this long means that the page has what it asked for. */
const QUIET_MS = 500;

interface Traffic {
  readonly onTheWay: Set<Request>;
  /** The request for the document the page is moving to, until it is there. */
  opening: Request | null;
  quietSince: number;
}

const traffic = new WeakMap<Page, Traffic>();

/** Follows the requests of a page. The test fixture calls this for every page. */
export function followRequests(page: Page): void {
  const state: Traffic = {
    onTheWay: new Set(),
    opening: null,
    quietSince: Date.now(),
  };
  traffic.set(page, state);
  const ended = (request: Request) => {
    if (state.onTheWay.delete(request)) state.quietSince = Date.now();
  };
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === LIVE) return;
    if (request.isNavigationRequest()) state.opening = request;
    state.onTheWay.add(request);
  });
  page.on("requestfinished", ended);
  page.on("requestfailed", ended);
  page.on("framenavigated", (frame) => {
    // A new document: what the one before it asked for may never be told to
    // have ended. A move inside the app keeps its document, and its requests.
    if (frame !== page.mainFrame() || state.opening === null) return;
    for (const request of [...state.onTheWay]) {
      if (request !== state.opening) ended(request);
    }
    state.opening = null;
  });
}

/**
 * Waits until the page has loaded and nothing it asked for is on its way.
 * Playwright's own "networkidle" never comes here: the live updates hold one
 * request open for as long as somebody is signed in. `but` names what the test
 * itself holds back, which would never end either.
 */
export async function untilQuiet(
  page: Page,
  { but = () => false }: { but?: (request: Request) => boolean } = {},
): Promise<void> {
  const state = traffic.get(page);
  if (!state) {
    throw new Error(
      'The requests of this page are not followed. Import `test` from "../src/index.js", not from "@playwright/test".',
    );
  }
  await page.waitForLoadState();
  await expect
    .poll(
      () => ({
        onTheWay: [...state.onTheWay]
          .filter((request) => !but(request))
          .map((request) => request.url()),
        quiet: Date.now() - state.quietSince >= QUIET_MS,
      }),
      {
        message: "the page should have what it asked for",
        intervals: [50],
        timeout: 30_000,
      },
    )
    .toEqual({ onTheWay: [], quiet: true });
}
