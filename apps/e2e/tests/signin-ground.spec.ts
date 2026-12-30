import type { Page } from "@playwright/test";
import { expect, SIZES, test, untilQuiet } from "../src/index.js";

// Issue #737: the words of the sign-in page stand on lights that drift. axe
// judges no words on a picture, so the browser tests clear those lights away
// before it looks (src/clear-view.ts), and what they do to the words is measured
// here. The words are taken away, the ground is photographed at some moments of
// its way, and the colour of each word is held against every pixel behind it.

/** From where the lights start to where they turn round. */
const MOMENTS = [0, 0.5, 1];

interface Words {
  readonly words: string;
  readonly colour: string;
  /** What WCAG asks for: 3 to 1 for large words, 4.5 to 1 for the others. */
  readonly least: number;
  /** Its place on the page, not in the window. */
  readonly box: readonly [x: number, y: number, width: number, height: number];
}

/** Every line of words that a person can see, with its own colour. */
const wordsOf = (page: Page): Promise<Words[]> =>
  page.evaluate(() => {
    const found = [];
    const texts = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    while (texts.nextNode()) {
      const text = texts.currentNode;
      const words = text.nodeValue?.trim();
      const el = text.parentElement;
      if (!words || !el || el.closest(".sr-only, script, style")) continue;
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const css = getComputedStyle(el);
      // Drawn in a gradient of their own, which tokens.test.ts measures.
      if (css.backgroundClip === "text") continue;
      const size = Number.parseFloat(css.fontSize);
      const bold = Number(css.fontWeight) >= 700;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const { x, y, width, height } of range.getClientRects()) {
        found.push({
          words,
          colour: css.color,
          least: size >= 24 || (bold && size >= 18.66) ? 3 : 4.5,
          box: [x + scrollX, y + scrollY, width, height] as const,
        });
      }
    }
    return found;
  });

const placesOf = (lines: Words[]) =>
  lines.map(({ words, box }) => `${words} at ${box.map(Math.round).join(" ")}`);

/** The words, once two looks a moment apart find them in the same places. */
async function wordsAtRest(page: Page): Promise<Words[]> {
  await untilQuiet(page);
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const rise of document.getAnimations()) {
      const { endTime } = rise.effect?.getComputedTiming() ?? {};
      if (Number.isFinite(endTime)) rise.finish();
    }
  });
  let lines: Words[] = [];
  await expect
    .poll(
      async () => {
        const before = placesOf(lines).join();
        lines = await wordsOf(page);
        return placesOf(lines).join() === before;
      },
      { message: "the words should come to rest", intervals: [250] },
    )
    .toBe(true);
  return lines;
}

/** Puts both lights at the same part of their way, and holds them there. */
const driftTo = (page: Page, part: number) =>
  page.evaluate((share) => {
    const ways = [...document.querySelectorAll(".signin-orb")].flatMap((orb) =>
      orb.getAnimations(),
    );
    for (const way of ways) {
      way.pause();
      way.currentTime = Number(way.effect?.getTiming().duration) * share;
    }
    return ways.length;
  }, part);

/**
 * The lowest contrast of each line of words with the pixels that were behind
 * it, and 0 for one that the photograph does not show.
 */
const lowestOn = (desk: Page, photograph: string, lines: Words[]) =>
  desk.evaluate(
    async ([picture, all]) => {
      const file = await fetch(`data:image/png;base64,${picture}`);
      const image = await createImageBitmap(await file.blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      const paint = canvas.getContext("2d", { willReadFrequently: true });
      if (!paint) throw new Error("This browser draws no canvas.");
      // Any colour CSS can write is read from a pixel painted in it.
      const inks = all.map(({ colour }) => {
        paint.clearRect(0, 0, 1, 1);
        paint.fillStyle = colour;
        paint.fillRect(0, 0, 1, 1);
        return paint.getImageData(0, 0, 1, 1).data;
      });
      paint.drawImage(image, 0, 0);
      const linear = (value: number) => {
        const part = value / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      };
      const light = (r: number, g: number, b: number) =>
        0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      return all.map(({ box: [x, y, width, height] }, at) => {
        const isShown =
          Math.min(x, y) >= 0 &&
          x + width <= image.width &&
          y + height <= image.height;
        if (!isShown) return 0;
        const [r = 0, g = 0, b = 0, alpha = 0] = inks[at] ?? [];
        const share = alpha / 255;
        const over = (ink: number, ground: number) =>
          ink * share + ground * (1 - share);
        const { data } = paint.getImageData(
          Math.floor(x),
          Math.floor(y),
          Math.ceil(width),
          Math.ceil(height),
        );
        let lowest = 21;
        for (let i = 0; i < data.length; i += 4) {
          const [R = 0, G = 0, B = 0] = data.subarray(i, i + 3);
          const ink = light(over(r, R), over(g, G), over(b, B)) + 0.05;
          const ground = light(R, G, B) + 0.05;
          lowest = Math.min(
            lowest,
            Math.max(ink, ground) / Math.min(ink, ground),
          );
        }
        return lowest;
      });
    },
    [photograph, lines] as const,
  );

test.describe("The words of the sign-in page on its lights", () => {
  test.use({ reducedMotion: "no-preference" });

  for (const [size, colorScheme] of SIZES.flatMap(
    (at) =>
      [
        [at, "light"],
        [at, "dark"],
      ] as const,
  )) {
    test(`can be read all along their way, in the ${colorScheme} theme at ${String(size.width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme });
      await page.goto("/login");
      await expect(page.locator(".signin-ground canvas")).toBeVisible();
      // The last words to come: the site is asked first whether it is a demo.
      await expect(page.getByRole("button", { name: "Finance" })).toBeVisible();
      const lines = await wordsAtRest(page);
      expect(lines.map(({ words }) => words)).toEqual(
        expect.arrayContaining(["AI reads", "Finance"]),
      );
      await page.addStyleTag({
        content: `* { color: transparent !important; transition: none !important }
          svg, .kit-gradient-text { visibility: hidden !important }`,
      });

      const desk = await page.context().newPage();
      const lowest = lines.map(() => 21);
      const photographs = new Set<string>();
      for (const part of MOMENTS) {
        expect(await driftTo(page, part)).toBe(2);
        const picture = await page.screenshot({ fullPage: true });
        const photograph = picture.toString("base64");
        photographs.add(photograph);
        // Else it would show another ground behind each of them.
        expect(placesOf(await wordsOf(page)), "the words stand still").toEqual(
          placesOf(lines),
        );
        for (const [at, now] of (
          await lowestOn(desk, photograph, lines)
        ).entries()) {
          lowest[at] = Math.min(lowest[at] ?? 21, now);
        }
      }
      expect(photographs.size, "the lights move").toBe(MOMENTS.length);
      const tooPale = lines.flatMap(({ words, least }, at) => {
        const now = lowest[at] ?? 0;
        return now < least ? [`"${words}" ${now.toFixed(2)} to 1`] : [];
      });
      expect(tooPale).toEqual([]);
    });
  }
});
