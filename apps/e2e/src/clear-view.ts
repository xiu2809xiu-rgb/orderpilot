import type { JSHandle, Page } from "@playwright/test";

// axe judges no word that shares its place with something else: it answers
// "incomplete", which nobody would read. So what lies over words or behind them
// on purpose is away while it looks, and what it does to the words it meets is
// measured by a test of its own, named here.

/** Whole elements that are away. */
const AWAY = [
  // The marks at the edges of a scroll box: ScrollRegion.contrast.test.ts.
  ".sr-edges",
  // The ring of a press. Its layer covers the window and is empty but for the moment after one.
  ".click-pulse-layer",
  // The dots behind the words of an empty state: tokens.test.ts.
  '[data-slot="dot-pattern"]',
  // The lights behind the sign-in page: signin-ground.spec.ts.
  ".signin-ground",
  // The light along the edge of the sign-in card. Its box covers the card, and a mask leaves only the edge.
  ".kit-shine",
];

/** Drawn beside words by their own element, which axe takes for their ground. */
const BESIDE = [
  // The line that joins the entries of Home.
  ".home-entry::before",
];

/** The ground of its element, drawn by a pseudo-element, which axe does not read as one. */
const GROUNDS = [".df-bar"];

/** The cleared page. `putBack` leaves it as it was found. */
export interface ClearView {
  /**
   * Makes what floats over the page see-through: a message in the corner, the
   * bar of a selection, Spark's panel. Not taken out, so the keyboard keeps its
   * place in it.
   */
  readonly hideFloats: () => void;
  readonly putBack: () => void;
}

/**
 * Clears the view for axe.
 *
 * A cell that stays in place while its table scrolls lies over the cells beside
 * it, so it goes back among them. A box that scrolls keeps words out of sight,
 * and axe finds their ground only when the box itself has a colour: it gets the
 * one that shows through it. A box over a picture or a gradient gets none, so
 * axe still says that it cannot judge the words there.
 */
export function clearTheView(page: Page): Promise<JSHandle<ClearView>> {
  return page.evaluateHandle(
    ({ away, beside, grounds }) => {
      const undo: (() => void)[] = [];
      const set = (el: HTMLElement, name: string, value: string) => {
        const before = el.style.getPropertyValue(name);
        const priority = el.style.getPropertyPriority(name);
        el.style.setProperty(name, value, "important");
        undo.push(() => {
          el.style.setProperty(name, before, priority);
        });
      };
      const everything = () => document.querySelectorAll<HTMLElement>("body *");

      const canvas = document.createElement("canvas");
      const paint = canvas.getContext("2d", { willReadFrequently: true });
      if (!paint) throw new Error("This browser draws no canvas.");
      /** What shows through a box, or null when that is a picture or a gradient. */
      const groundOf = (box: Element): string | null => {
        const layers: string[] = [];
        for (let el: Element | null = box; el; el = el.parentElement) {
          const css = getComputedStyle(el);
          if (css.backgroundImage !== "none") return null;
          layers.unshift(css.backgroundColor);
          paint.clearRect(0, 0, 1, 1);
          for (const layer of layers) {
            paint.fillStyle = layer;
            paint.fillRect(0, 0, 1, 1);
          }
          const [r, g, b, alpha] = paint.getImageData(0, 0, 1, 1).data;
          if (alpha === 255) return `rgb(${[r, g, b].join(" ")})`;
        }
        return null;
      };

      for (const el of document.querySelectorAll<HTMLElement>(
        grounds.join(","),
      )) {
        const { backgroundColor } = getComputedStyle(el, "::before");
        set(el, "background-color", backgroundColor);
      }
      const drawn = [...beside, ...grounds.map((name) => `${name}::before`)];
      const sheet = document.createElement("style");
      sheet.textContent = `
        ${away.join(",")} { display: none !important; }
        ${drawn.join(",")} { content: none !important; }
        :is(th, td).sticky { position: static !important; }`;
      document.head.append(sheet);
      undo.push(() => {
        sheet.remove();
      });

      for (const el of everything()) {
        const { overflowX, overflowY } = getComputedStyle(el);
        if (!/auto|scroll/.test(`${overflowX} ${overflowY}`)) continue;
        const hides =
          el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
        const ground = hides ? groundOf(el) : null;
        if (ground === null) continue;
        const { scrollLeft: left, scrollTop: top } = el;
        undo.push(() => {
          el.scrollTo({ left, top, behavior: "instant" });
        });
        el.scrollTo({ left: 0, top: 0, behavior: "instant" });
        set(el, "background-color", ground);
        set(el, "overflow-x", "auto");
        set(el, "overflow-y", "auto");
      }

      return {
        hideFloats: () => {
          for (const el of everything()) {
            if (getComputedStyle(el).position === "fixed") {
              set(el, "opacity", "0");
            }
          }
        },
        putBack: () => {
          for (const back of undo.reverse()) back();
        },
      };
    },
    { away: AWAY, beside: BESIDE, grounds: GROUNDS },
  );
}
