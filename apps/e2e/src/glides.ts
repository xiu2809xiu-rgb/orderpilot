import { expect, type Locator, type Page } from "@playwright/test";

/** The four edges of a box in the window, in CSS pixels. */
export interface Place {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The highlight of a strip on its way from one entry to the next. */
export interface Glide {
  now: Place;
  /** Where the entry it goes to stands. */
  end: Place;
  /** Its colour and its thin edge. */
  ground: string;
}

/**
 * From now on a highlight that sets off in this strip waits at its first
 * moment, and so does every fade of its entries: a machine under load then
 * measures the same as a quick one. `glideAt` moves it on, `letGlide` lets go.
 */
export async function holdGlides(strip: Locator): Promise<void> {
  // The strip is watched once the browser had nothing else to do.
  await expect(strip).toHaveAttribute("data-glides", "");
  await strip.evaluate((element) => {
    new MutationObserver(() => {
      for (const motion of element.getAnimations({ subtree: true })) {
        motion.pause();
        motion.currentTime = 0;
      }
    }).observe(element, { subtree: true, attributeFilter: ["data-glide"] });
  });
}

/**
 * Waits for a highlight to set off, moves the strip to a share of its time, from
 * 0 to 1, and says where the highlight is then.
 */
export async function glideAt(strip: Locator, share: number): Promise<Glide> {
  // The entry is marked when the page it opens is ready, not at the press.
  await expect(strip.locator('[data-glide="on"]')).toHaveCount(1);
  const glide = await strip.evaluate((element, part) => {
    const entry = element.querySelector('[data-glide="on"]');
    if (!entry) return null;
    const endOf = (motion: Animation) =>
      Number(motion.effect?.getComputedTiming().endTime);
    const way = entry
      .getAnimations({ subtree: true })
      .find(
        ({ effect }) =>
          effect instanceof KeyframeEffect && effect.pseudoElement !== null,
      );
    if (!way) return null;
    const time = part * endOf(way);
    for (const motion of element.getAnimations({ subtree: true })) {
      // A hair before its end at the most: a browser no longer lists a movement
      // that stands there, and then nothing could let go of it.
      motion.currentTime = Math.min(time, endOf(motion) - 0.01);
    }
    const { left, top, right, bottom } = entry.getBoundingClientRect();
    const light = getComputedStyle(entry, "::before");
    // "none" once it is there, else "12px 40px", or "12px" on one line.
    const [x = 0, y = 0] = light.translate.split(" ").map(Number.parseFloat);
    const now = { left: left + (x || 0), top: top + (y || 0) };
    return {
      now: {
        ...now,
        right: now.left + Number.parseFloat(light.width),
        bottom: now.top + Number.parseFloat(light.height),
      },
      end: { left, top, right, bottom },
      ground: `${light.backgroundColor} ${light.boxShadow}`,
    };
  }, share);
  if (!glide) throw new Error("No highlight is on its way in this strip.");
  return glide;
}

/** Lets a held highlight run to its end, and waits until it is there. */
export async function letGlide(strip: Locator): Promise<void> {
  await strip.evaluate((element) => {
    for (const motion of element.getAnimations({ subtree: true }))
      motion.play();
  });
  await expect(strip.locator("[data-glide]")).toHaveCount(0);
}

/**
 * The part of the window in which a person sees the held highlight. A box that
 * is worked out right can still be cut off or covered, and only a picture shows
 * that. The highlight is magenta in it, which nothing else is: a comparison
 * with a picture without it also finds words that are drawn a hair differently.
 * Its round ends and its own layer can cost it a pixel or two on each side.
 */
export async function seenOf(page: Page, strip: Locator): Promise<Place> {
  const area = await strip.boundingBox();
  const window = page.viewportSize();
  if (!area || !window) throw new Error("The strip is not drawn.");
  const x = Math.max(0, Math.floor(area.x));
  const y = Math.max(0, Math.floor(area.y));
  const clip = {
    x,
    y,
    width: Math.min(window.width, Math.ceil(area.x + area.width)) - x,
    height: Math.min(window.height, Math.ceil(area.y + area.height)) - y,
  };
  const loud = await page.addStyleTag({
    content:
      '[data-glide="on"]::before { background: #f0f !important; box-shadow: none !important; }',
  });
  const picture = await page.screenshot({ clip });
  await loud.evaluate((element) => {
    (element as Element).remove();
  });
  const seen = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (letter) =>
      letter.charCodeAt(0),
    );
    const image = await createImageBitmap(new Blob([bytes]));
    const sheet = new OffscreenCanvas(image.width, image.height);
    const context = sheet.getContext("2d");
    if (!context) throw new Error("This browser draws no pictures.");
    context.drawImage(image, 0, 0);
    const { data, width, height } = context.getImageData(
      0,
      0,
      image.width,
      image.height,
    );
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let at = 0; at < data.length; at += 4) {
      const [red = 0, green = 255, blue = 0] = data.subarray(at, at + 3);
      if (red < 200 || green > 60 || blue < 200) continue;
      const column = (at / 4) % width;
      const row = Math.floor(at / 4 / width);
      left = Math.min(left, column);
      right = Math.max(right, column + 1);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row + 1);
    }
    return right === 0 ? null : { left, top, right, bottom };
  }, picture.toString("base64"));
  if (!seen) throw new Error("Nothing of the highlight can be seen.");
  return {
    left: seen.left + x,
    top: seen.top + y,
    right: seen.right + x,
    bottom: seen.bottom + y,
  };
}
