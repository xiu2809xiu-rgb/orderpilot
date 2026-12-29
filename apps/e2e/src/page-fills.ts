import type { Page, Request } from "@playwright/test";
import { untilQuiet } from "./quiet.js";

// What a person sees while a page's records are on their way, and when they
// come (issue #729): grey blocks, which melt into the words they stood for, and
// nothing that was there already moves or goes.

/** What the app asks before it draws a page: who is signed in, and what is new. */
const BEFORE_A_PAGE = /^\/api\/v1\/(?:auth|live|health)/;

function asksForRecords(request: Request): boolean {
  const { pathname } = new URL(request.url());
  return (
    request.method() === "GET" &&
    pathname.startsWith("/api/") &&
    !BEFORE_A_PAGE.test(pathname)
  );
}

/** How much later each answer comes than the one before it. */
const APART_MS = 80;

export interface HeldAnswers {
  /** Waits until the page has its code and its words, and only its records are missing. */
  readonly arePending: () => Promise<void>;
  /** Lets the answers come, one after another, and waits until the page is quiet. */
  readonly come: () => Promise<void>;
}

/** From now on the page gets no record, until the test lets the answers come. */
export async function holdAnswers(page: Page): Promise<HeldAnswers> {
  const held: (() => void)[] = [];
  let through = false;
  await page.route("**/api/**", async (route) => {
    if (!through && asksForRecords(route.request())) {
      await new Promise<void>((go) => held.push(go));
    }
    await route.fallback();
  });
  return {
    arePending: () => untilQuiet(page, { but: asksForRecords }),
    come: async () => {
      // An answer can lead to another question, which goes to the end of the row.
      for (let next = held.shift(); next; next = held.shift()) {
        next();
        await page.waitForTimeout(APART_MS);
      }
      through = true;
      await untilQuiet(page);
    },
  };
}

/** What happened on a page while it filled in. */
export interface Fill {
  /** What the browser saw pushed about, and by how much of the window. */
  readonly pushed: readonly { by: number; what: string[] }[];
  /** How often the whole page went away again for a placeholder. */
  readonly away: number;
  /** What came in slowly, by its words, as `wordsOn` names them. */
  readonly faded: readonly string[];
}

interface Notes {
  pushed: { by: number; what: string[] }[];
  away: number;
  faded: Element[];
  /** Where the fades that begin from now on stop and wait, in milliseconds. */
  hold: number | null;
}

type NotingWindow = Window & { opFill: Notes };

/** Notes from the first moment what happens on each page that is opened from now on. */
export async function watchFill(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const notes: Notes = { pushed: [], away: 0, faded: [], hold: null };
    (window as unknown as NotingWindow).opFill = notes;

    const nameOf = (node: Node | null) => {
      const element = node instanceof Element ? node : node?.parentElement;
      if (!element) return "something that has gone";
      const words = element.textContent.trim().replace(/\s+/g, " ");
      const look = element.getAttribute("class")?.split(" ").slice(0, 3) ?? [];
      return `${[element.tagName.toLowerCase(), ...look].join(".")} "${words.slice(0, 40)}"`;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number;
        sources: {
          node: Node | null;
          previousRect: DOMRectReadOnly;
          currentRect: DOMRectReadOnly;
        }[];
      }[]) {
        notes.pushed.push({
          by: entry.value,
          what: entry.sources.map(
            ({ node, previousRect: was, currentRect: is }) =>
              `${nameOf(node)} x ${String(Math.round(is.x - was.x))} y ${String(Math.round(is.y - was.y))} h ${String(Math.round(is.height - was.height))}`,
          ),
        });
      }
    }).observe({ type: "layout-shift", buffered: true });

    // The placeholder that stands for a page whose code is on its way. React
    // draws it again, and hides the page, when a part asks for something late.
    let there = false;
    new MutationObserver(() => {
      const standsIn = document.querySelector("main .dx-skeleton") !== null;
      if (standsIn && there) notes.away += 1;
      there = !standsIn && document.querySelector("main .dx-page") !== null;
    }).observe(document, { childList: true, subtree: true });

    const animate = Reflect.get(Element.prototype, "animate");
    Element.prototype.animate = function (frames, options) {
      const run = animate.call(this, frames, options);
      const melts = this.matches(".dx-melting");
      const [first] = Array.isArray(frames) ? frames : [];
      const comes = first?.opacity === 0.1;
      if (comes) notes.faded.push(this);
      if ((melts || comes) && notes.hold !== null) {
        run.pause();
        run.currentTime = notes.hold;
      }
      return run;
    };
  });
}

/** The fades that begin from now on stop at this moment of their time and wait. */
export async function holdFades(page: Page, atMs: number): Promise<void> {
  await page.evaluate((moment) => {
    (window as unknown as NotingWindow).opFill.hold = moment;
  }, atMs);
}

/** What has happened on the page since it was opened. */
export function fillOf(page: Page): Promise<Fill> {
  return page.evaluate(() => {
    const { pushed, away, faded } = (window as unknown as NotingWindow).opFill;
    return {
      pushed,
      away,
      faded: faded
        .flatMap((root) => [root, ...root.querySelectorAll("*")])
        .map(({ tagName, textContent }) => `${tagName} ${textContent}`),
    };
  });
}

/** Where words stand, from the top left of what the page scrolls. */
export interface Standing {
  readonly x: number;
  readonly y: number;
}

/**
 * What a person can read on the page now, and where. Words that stand there
 * more than once are left out: nobody could say which is which later.
 */
export function wordsOn(page: Page): Promise<Record<string, Standing>> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) throw new Error("There is no page.");
    const found = new Map<string, Standing | null>();
    for (const element of main.querySelectorAll("*")) {
      // The space without a width that gives a block its line says nothing.
      const says = [...element.childNodes].some(
        (child) =>
          child.nodeType === Node.TEXT_NODE &&
          child.textContent?.replace("\u200b", "").trim(),
      );
      if (!says || !element.checkVisibility({ visibilityProperty: true }))
        continue;
      if (element.closest('[data-slot="skeleton"], .dx-bone, .sr-only'))
        continue;
      const { x, y } = element.getBoundingClientRect();
      const what = `${element.tagName} ${element.textContent}`;
      found.set(what, found.has(what) ? null : { x, y: y + main.scrollTop });
    }
    return Object.fromEntries(
      [...found].filter(
        (entry): entry is [string, Standing] => entry[1] !== null,
      ),
    );
  });
}

/** A hair more than the rounding of a line of text. */
const SAME_PLACE_PX = 3;

/** The words that stood on the page before and stand somewhere else now. */
export function movedBetween(
  before: Readonly<Record<string, Standing>>,
  now: Readonly<Record<string, Standing>>,
): string[] {
  return Object.entries(before).flatMap(([what, was]) => {
    const is = now[what];
    if (!is) return [];
    const [x, y] = [is.x - was.x, is.y - was.y];
    return Math.max(Math.abs(x), Math.abs(y)) <= SAME_PLACE_PX
      ? []
      : [`${what}: x ${x.toFixed(1)}, y ${y.toFixed(1)}`];
  });
}
