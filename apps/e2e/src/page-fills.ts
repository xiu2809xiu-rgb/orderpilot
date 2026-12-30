import type { Page } from "@playwright/test";
import type { Card, Sight, Standing, Words } from "./sights.js";

// What a person sees while a page's records are on their way, and when they
// come (issue #729): grey blocks, which melt into the words they stood for, and
// nothing that was there already moves or goes.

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
  /** The cards in this part of the page now. */
  cardsIn: (part: Element) => Card[];
}

type NotingWindow = Window & { opFill: Notes };

/** Notes from the first moment what happens on each page that is opened from now on. */
export async function watchFill(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const isShown = (element: Element) =>
      element.checkVisibility({ visibilityProperty: true });
    const standingOf = ({ left, right, top, bottom }: DOMRect): Standing => ({
      x: left,
      y: top + (document.querySelector("main")?.scrollTop ?? 0),
      seen: right > 0 && bottom > 0 && left < innerWidth && top < innerHeight,
    });
    const nameOf = (node: Node | null) => {
      const element = node instanceof Element ? node : node?.parentElement;
      if (!element) return "something that has gone";
      const words = element.textContent.trim().replace(/\s+/g, " ");
      const look = element.getAttribute("class")?.split(" ").slice(0, 3) ?? [];
      return `${[element.tagName.toLowerCase(), ...look].join(".")} "${words.slice(0, 40)}"`;
    };

    const wordsIn: Notes["wordsIn"] = (parts) => {
      const found: Record<string, Standing[]> = {};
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
        if (!says || !isShown(element)) continue;
        if (element.closest('[data-slot="skeleton"], .dx-bone, .sr-only'))
          continue;
        (found[`${element.tagName} ${element.textContent}`] ??= []).push(
          standingOf(element.getBoundingClientRect()),
        );
      }
      return found;
    };
    const cardsIn: Notes["cardsIn"] = (part) =>
      [...part.querySelectorAll(".dx-card")].filter(isShown).map((card) => {
        const box = card.getBoundingClientRect();
        return { ...standingOf(box), width: box.width, name: nameOf(card) };
      });
    const notes: Notes = {
      pushed: [],
      away: 0,
      faded: [],
      hold: null,
      wordsIn,
      cardsIn,
    };
    (window as unknown as NotingWindow).opFill = notes;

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
    // What stood hidden until its place was known comes by a transition.
    document.addEventListener("transitionrun", ({ target }) => {
      if (notes.hold === null || !(target instanceof Element)) return;
      if (!target.matches(".dx-late")) return;
      for (const run of target.getAnimations()) {
        run.pause();
        run.currentTime = notes.hold;
      }
    });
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

/** Everything until now is forgotten, for a page that another one led to. */
export async function forgetFill(page: Page): Promise<void> {
  await page.evaluate(() => {
    const notes = (window as unknown as NotingWindow).opFill;
    notes.pushed.length = 0;
    notes.faded.length = 0;
    notes.away = 0;
  });
}

/** What has happened on the page since it was opened, or since it was forgotten. */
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

/** What a person sees on the page now. */
export function sightOf(page: Page): Promise<Sight> {
  return page.locator("main").evaluate((part) => {
    const { wordsIn, cardsIn } = (window as unknown as NotingWindow).opFill;
    return { words: wordsIn([part]), cards: cardsIn(part) };
  });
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

/** How far the page runs out of the room it has beside the menu, in pixels. */
export function runsOutBy(page: Page): Promise<number> {
  return page
    .locator("main")
    .evaluate((main) => main.scrollWidth - main.clientWidth);
}
