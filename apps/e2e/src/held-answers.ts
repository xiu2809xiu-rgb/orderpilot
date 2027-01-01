import type { Page, Request, Route } from "@playwright/test";
import { untilQuiet } from "./quiet.js";

/** What the app asks whatever the page is: who is signed in, how one may sign in, and to be told what is new. */
const BEFORE_A_PAGE = /^\/api\/v1\/(?:auth\/(?:me|options)|live)$/;

function asksForRecords(request: Request): boolean {
  const { pathname } = new URL(request.url());
  return (
    request.method() === "GET" &&
    pathname.startsWith("/api/") &&
    !BEFORE_A_PAGE.test(pathname)
  );
}

/**
 * Holds back what is asked for at one address until the function it gives is
 * called. The server answers it then, or what `answer` says.
 */
export async function holdBack(
  page: Page,
  address: string,
  answer: (route: Route) => Promise<void> = (route) => route.continue(),
): Promise<() => void> {
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(address, async (route) => {
    await held;
    await answer(route);
  });
  return letGo;
}

/** How much later each answer comes than the one before it. */
const APART_MS = 80;

export interface HeldAnswers {
  /** Waits until the page has its code and its words, and only its records are missing. */
  readonly arePending: () => Promise<void>;
  /** Lets the answers come one after another, with a look at the page after each, and waits until it is quiet. */
  readonly come: (look?: () => Promise<void>) => Promise<void>;
  /** Holds back what the page asks for from now on. */
  readonly hold: () => void;
}

/**
 * From now on the page gets no record until the test lets the answers come, in
 * the order they were asked for or the last one first. With `letThrough` it
 * begins with the first `hold()`.
 */
export async function holdAnswers(
  page: Page,
  { lastFirst = false, letThrough = false } = {},
): Promise<HeldAnswers> {
  const held: (() => void)[] = [];
  const next = () => (lastFirst ? held.pop() : held.shift());
  let through = letThrough;
  await page.route("**/api/**", async (route) => {
    if (!through && asksForRecords(route.request())) {
      await new Promise<void>((go) => held.push(go));
    }
    await route.fallback();
  });
  return {
    arePending: () => untilQuiet(page, { but: asksForRecords }),
    come: async (look) => {
      // An answer can lead to another question, which waits like the others.
      for (let go = next(); go; go = next()) {
        go();
        await page.waitForTimeout(APART_MS);
        await look?.();
      }
      through = true;
      await untilQuiet(page);
    },
    hold: () => {
      through = false;
    },
  };
}
