import type { Page, Request } from "@playwright/test";
import { untilQuiet } from "./quiet.js";

// What a person sees while a page's records are on their way, and when they
// come (issue #729): grey blocks, which melt into the words they stood for, and
// nothing that was there already moves or goes.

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

/** Where words stand, from the top left of what the page scrolls. */
export interface Standing {
  readonly x: number;
  readonly y: number;
  /** Whether some of them is in the window, where a person sees it. */
  readonly seen: boolean;
}

/** The words on a page, each with every place it stands at. */
export type Words = Readonly<Record<string, readonly Standing[]>>;

/** What happened on a page while it filled in. */
export interface Fill {
  /** What the browser saw pushed about, and by how much of the window. */
  readonly pushed: readonly { by: number; what: string[] }[];
  /** How often the whole page went away again for a placeholder. */
  readonly away: number;
  /** What came in slowly, by its words. */
  readonly faded: Words;
}

interface Notes {
  pushed: { by: number; what: string[] }[];
  away: number;
  faded: Element[];
  /** Where the fades that begin from now on stop and wait, in milliseconds. */
  hold: number | null;
  /** What a person can read in these parts of the page now. */
  wordsIn: (parts: readonly Element[]) => Record<string, Standing[]>;
}

type NotingWindow = Window & { opFill: Notes };

/** Notes from the first moment what happens on each page that is opened from now on. */
export async function watchFill(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const wordsIn: Notes["wordsIn"] = (parts) => {
      const found: Record<string, Standing[]> = {};
      const scrolled = document.querySelector("main")?.scrollTop ?? 0;
      for (const element of parts.flatMap((part) => [
        part,
        ...part.querySelectorAll("*"),
      ])) {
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
        const { left, right, top, bottom } = element.getBoundingClientRect();
        (found[`${element.tagName} ${element.textContent}`] ??= []).push({
          x: left,
          y: top + scrolled,
          seen:
            right > 0 && bottom > 0 && left < innerWidth && top < innerHeight,
        });
      }
      return found;
    };
    const notes: Notes = {
      pushed: [],
      away: 0,
      faded: [],
      hold: null,
      wordsIn,
    };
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
      there = !standsIn && document.querySelector("main > div > *") !== null;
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

/** The fades until now are forgotten: from here on `fillOf` tells only of what came in after. */
export async function forgetFades(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as NotingWindow).opFill.faded.length = 0;
  });
}

/** What has happened on the page since it was opened. */
export function fillOf(page: Page): Promise<Fill> {
  return page.evaluate(() => {
    const notes = (window as unknown as NotingWindow).opFill;
    return {
      pushed: notes.pushed,
      away: notes.away,
      faded: notes.wordsIn(notes.faded),
    };
  });
}

/** What a person can read on the page now, and where. */
export function wordsOn(page: Page): Promise<Words> {
  return page.evaluate(() => {
    const notes = (window as unknown as NotingWindow).opFill;
    const main = document.querySelector("main");
    if (!main) throw new Error("There is no page.");
    return notes.wordsIn([main]);
  });
}

/** A hair more than the rounding of a line of text. */
const SAME_PLACE_PX = 3;

const awayFrom = (was: Standing) => (is: Standing) => ({
  x: is.x - was.x,
  y: is.y - was.y,
  by: Math.max(Math.abs(is.x - was.x), Math.abs(is.y - was.y)),
});

/** The words that a person saw on the page before, and that stand somewhere else now or are gone. */
export function movedBetween(before: Words, now: Words): string[] {
  return Object.entries(before).flatMap(([what, places]) =>
    places
      .filter(({ seen }) => seen)
      .flatMap((was) => {
        const [nearest] = (now[what] ?? [])
          .map(awayFrom(was))
          .sort((one, other) => one.by - other.by);
        if (!nearest) return [`${what}: gone`];
        return nearest.by <= SAME_PLACE_PX
          ? []
          : [`${what}: x ${nearest.x.toFixed(1)}, y ${nearest.y.toFixed(1)}`];
      }),
  );
}

/** The words that a person saw all the time, and that came in slowly all the same, as if they were new. */
export function cameAgain(before: Words, faded: Words): string[] {
  return Object.entries(before)
    .filter(([what, places]) =>
      places.some(
        (was) =>
          was.seen &&
          (faded[what] ?? []).some(
            (is) => awayFrom(was)(is).by <= SAME_PLACE_PX,
          ),
      ),
    )
    .map(([what]) => what);
}

/** The grey blocks of the page itself, without the ones that only show what a block looks like. */
export const BLOCKS =
  'main :is([data-slot="skeleton"], .dx-bone):not([data-sample] *)';

/** What waits on the page for its place (`.dx-late`) and has not come, by its words. */
export function keptBack(page: Page): Promise<string[]> {
  return page
    .locator("main .dx-late")
    .evaluateAll((parts) =>
      parts
        .filter((part) => getComputedStyle(part).opacity !== "1")
        .map((part) => part.textContent.trim().slice(0, 60)),
    );
}
