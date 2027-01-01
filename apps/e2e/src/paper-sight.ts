import { expect, type Page } from "@playwright/test";

/** The most pixels that the app gives one canvas (apps/web, canvasScale.ts), at four bytes each. */
export const MOST_PIXELS = 16_777_216;

/** What the viewer of a paper shows. All of it is read at one moment. */
export interface PaperSight {
  /** How many times the page is as wide as its place. 1 is the whole width that a scroll bar beside it leaves. */
  readonly zoom: number;
  /** The frame that the page stands in is as wide as that place, however large the page. */
  readonly fills: boolean;
  /** The page is drawn, with a pixel for each of the screen or as many as a canvas may have: it is no smaller one made larger. */
  readonly sharp: boolean;
  /** The pixels of the page's drawing, those of all small pages together, and how many the page would need for one on each of the screen. */
  readonly pixels: {
    readonly page: number;
    readonly small: number;
    readonly needed: number;
  };
  /** The small pages by their number: those that are drawn, and those in view that still wait for it. */
  readonly small: {
    readonly drawn: readonly number[];
    readonly waiting: readonly number[];
  };
  /** How much of the window's height the frame takes, from 0 to 1. */
  readonly tall: number;
  /** How many px of what the screen shows of the app's page the frame leaves, over and under it. */
  readonly spare: number;
  /** How far the frame's upper and lower edge lie within what the window shows of the app's page. Below 0 for an edge that is out of sight. */
  readonly within: { readonly top: number; readonly bottom: number };
  /** How many pixels of the app lie past the right edge of the screen. */
  readonly past: number;
  /** How far the page has moved in its frame, and the app's own page under the bar. */
  readonly moved: {
    readonly left: number;
    readonly top: number;
    readonly screen: number;
  };
  /** Whether the box that somebody chose lies whole in the part of the frame that is on the screen. Null when none is chosen. */
  readonly chosen: boolean | null;
  /** What the focus is on: its name, or its place in the viewer when it has none. */
  readonly focus: string;
}

export function paperSight(page: Page): Promise<PaperSight> {
  return page.evaluate((most) => {
    const one = (selector: string, inside: ParentNode = document) => {
      const element = inside.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`There is no ${selector} on the page.`);
      return element;
    };
    const main = one("#main");
    const frame = one('[data-slot="page-frame"]');
    const sheet = one('[data-slot="page-sheet"]', frame);
    const viewer = frame.closest("section");
    if (!viewer || !frame.parentElement) throw new Error("No viewer is open.");

    const { width: wide, height: high } = sheet.getBoundingClientRect();
    const place = frame.parentElement.getBoundingClientRect().width;
    const drawing = sheet.querySelector("canvas");
    const ratio = Math.min(2, window.devicePixelRatio);
    const picture = sheet.querySelector("img");
    const area = (canvas: HTMLCanvasElement) => canvas.width * canvas.height;
    const whole = Math.abs(wide - frame.clientWidth) < 1;

    const inFrame = frame.getBoundingClientRect();
    const onScreen = main.getBoundingClientRect();
    const box = sheet
      .querySelector('[data-selected="true"]')
      ?.getBoundingClientRect();
    const active = document.activeElement;
    const small = [...viewer.querySelectorAll<HTMLElement>("[data-page]")].map(
      (button) => {
        const at = button.getBoundingClientRect();
        const rail = button.parentElement?.getBoundingClientRect() ?? at;
        return {
          no: Number(button.dataset.page),
          isDrawn: button.querySelector('canvas[data-drawn="true"]') !== null,
          isInView:
            at.right > rail.left &&
            at.left < rail.right &&
            at.bottom > Math.max(rail.top, onScreen.top) &&
            at.top < Math.min(rail.bottom, onScreen.bottom),
        };
      },
    );

    return {
      zoom: whole ? 1 : Math.round((wide / place) * 100) / 100,
      fills: Math.abs(inFrame.width - place) < 1,
      // The canvas of another page has its size before anything is on it.
      sharp:
        sheet.dataset.drawn === "true" &&
        (drawing
          ? Math.abs(drawing.width - Math.floor(wide * ratio)) <= 1 ||
            area(drawing) > most * 0.99
          : picture !== null && picture.complete && picture.naturalWidth > 0),
      pixels: {
        page: drawing ? area(drawing) : 0,
        small: [
          ...viewer.querySelectorAll<HTMLCanvasElement>("[data-page] canvas"),
        ].reduce((sum, canvas) => sum + area(canvas), 0),
        needed: Math.floor(wide * ratio) * Math.floor(high * ratio),
      },
      small: {
        drawn: small.filter((one) => one.isDrawn).map(({ no }) => no),
        waiting: small
          .filter((one) => one.isInView && !one.isDrawn)
          .map(({ no }) => no),
      },
      tall: inFrame.height / window.innerHeight,
      spare: main.clientHeight - inFrame.height,
      within: {
        top: inFrame.top - onScreen.top,
        bottom: onScreen.bottom - inFrame.bottom,
      },
      past: Math.max(
        document.documentElement.scrollWidth - window.innerWidth,
        main.scrollWidth - main.clientWidth,
      ),
      moved: {
        left: frame.scrollLeft,
        top: frame.scrollTop,
        screen: main.scrollTop,
      },
      chosen: box
        ? box.left >= inFrame.left &&
          box.right <= inFrame.right &&
          box.top >= Math.max(inFrame.top, onScreen.top) &&
          box.bottom <= Math.min(inFrame.bottom, onScreen.bottom)
        : null,
      focus:
        active?.getAttribute("aria-label") ??
        active?.getAttribute("data-slot") ??
        active?.textContent.trim() ??
        "",
    };
  }, MOST_PIXELS);
}

/** Whether the screen shows all of the frame, under the app's bar and over its foot. */
export const isWhole = ({ within }: PaperSight): boolean =>
  Math.min(within.top, within.bottom) >= 0;

/** Waits until the page stands so many times as wide as its place, in a frame that fills it, and is drawn for that. */
export async function expectPageAt(page: Page, zoom: number): Promise<void> {
  // A look at a page that is not there yet would end the poll below at once.
  await expect(page.locator('[data-slot="page-frame"]')).toBeVisible();
  await expect
    .poll(
      async () => {
        const sight = await paperSight(page);
        return { zoom: sight.zoom, sharp: sight.sharp, fills: sight.fills };
      },
      { message: "the page is drawn at this size", timeout: 20_000 },
    )
    .toEqual({ zoom, sharp: true, fills: true });
}
