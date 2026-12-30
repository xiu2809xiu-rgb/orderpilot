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

/**
 * Words under the room that a finger has round a small button. Nothing is drawn
 * there, but axe takes it for something that hides them. They go over it: with
 * the button under them, axe calls the button too small to press.
 */
const UNDER_A_BUTTONS_ROOM = [".dx-person .truncate"];

/**
 * Clears the view for axe. The function it gives back leaves the page as it was
 * found.
 *
 * What stays in place while its box scrolls, such as the last cell of a row,
 * lies over the words beside it, so it goes back among them. A box that scrolls
 * keeps words out of sight, the page's own `main` too, and axe counts them only
 * from the start of the box, only when the box itself has a colour, only when
 * nothing around it hides what does not fit, and in a dialog only as far as the
 * window goes. So the box goes back to its start and gets the colour that shows
 * through it, what hides cuts off instead, which looks the same, and the window
 * says that it has no end. A box over a picture or a gradient gets no colour, so
 * axe still says that it cannot judge the words there.
 */
export function clearTheView(page: Page): Promise<JSHandle<() => void>> {
  return page.evaluateHandle(
    ({ away, beside, grounds, under }) => {
      const undo: (() => void)[] = [];
      const set = (el: HTMLElement, name: string, value: string) => {
        const before = el.style.getPropertyValue(name);
        const priority = el.style.getPropertyPriority(name);
        el.style.setProperty(name, value, "important");
        undo.push(() => {
          el.style.setProperty(name, before, priority);
        });
      };
      const setOverflow = (el: HTMLElement, value: string) => {
        const { scrollLeft: left, scrollTop: top } = el;
        undo.push(() => {
          el.scrollTo({ left, top, behavior: "instant" });
        });
        el.scrollTo({ left: 0, top: 0, behavior: "instant" });
        set(el, "overflow-x", value);
        set(el, "overflow-y", value);
      };

      for (const side of ["innerWidth", "innerHeight"] as const) {
        const real = Object.getOwnPropertyDescriptor(window, side) ?? {};
        Object.defineProperty(window, side, { ...real, get: () => 1_000_000 });
        undo.push(() => {
          Object.defineProperty(window, side, real);
        });
      }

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
        ${under.join(",")} { position: relative !important; z-index: 1 !important; }`;
      document.head.append(sheet);
      undo.push(() => {
        sheet.remove();
      });

      for (const box of document.querySelectorAll<HTMLElement>("body *")) {
        const { overflow, position } = getComputedStyle(box);
        if (position === "sticky") {
          set(box, "position", "relative");
          for (const side of ["top", "right", "bottom", "left"]) {
            set(box, side, "auto");
          }
        }
        const hides =
          box.scrollWidth > box.clientWidth ||
          box.scrollHeight > box.clientHeight;
        if (!hides || !/auto|scroll/.test(overflow)) continue;
        const ground = groundOf(box);
        if (ground !== null) set(box, "background-color", ground);
        setOverflow(box, "auto");
        for (let el = box.parentElement; el; el = el.parentElement) {
          const css = getComputedStyle(el);
          if (!css.overflow.includes("hidden")) continue;
          setOverflow(el, "clip");
          // In a grid or a flex row only what hides may be smaller than its content.
          for (const side of ["min-width", "min-height"]) {
            if (css.getPropertyValue(side) === "auto") set(el, side, "0");
          }
        }
      }

      return () => {
        for (const back of undo.reverse()) back();
      };
    },
    {
      away: AWAY,
      beside: BESIDE,
      grounds: GROUNDS,
      under: UNDER_A_BUTTONS_ROOM,
    },
  );
}
