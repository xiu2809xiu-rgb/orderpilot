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
 * Waits for a highlight to set off, moves it to a share of its time, from 0 to
 * 1, and says where it is.
 */
export async function glideAt(strip: Locator, share: number): Promise<Glide> {
  // The entry is marked when the page it opens is ready, not at the press.
  await expect(strip.locator('[data-glide="on"]')).toHaveCount(1);
  const glide = await strip.evaluate((element, part) => {
    const entry = element.querySelector('[data-glide="on"]');
    if (!entry) return null;
    for (const motion of entry.getAnimations({ subtree: true })) {
      const { effect } = motion;
      if (!(effect instanceof KeyframeEffect) || !effect.pseudoElement)
        continue;
      motion.currentTime = part * Number(effect.getComputedTiming().duration);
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
      ground: light.backgroundColor,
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
 * The part of the window that changes when the held highlight is taken away:
 * what a person sees of it. A box that is worked out right can still be cut off
 * or covered, and only a picture shows that.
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
  const withIt = await page.screenshot({ clip });
  const away = await page.addStyleTag({
    content: '[data-glide="on"]::before { visibility: hidden; }',
  });
  const without = await page.screenshot({ clip });
  await away.evaluate((element) => {
    (element as Element).remove();
  });
  const changed = await page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (picture) => {
          const bytes = Uint8Array.from(atob(picture), (letter) =>
            letter.charCodeAt(0),
          );
          const image = await createImageBitmap(new Blob([bytes]));
          const sheet = new OffscreenCanvas(image.width, image.height);
          const context = sheet.getContext("2d");
          if (!context) throw new Error("This browser draws no pictures.");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }),
      );
      if (!a || !b) return null;
      let [left, top, right, bottom] = [a.width, a.height, 0, 0];
      for (let at = 0; at < a.data.length; at += 1) {
        // A step or two is the rounding of a colour, not a change.
        if (Math.abs((a.data[at] ?? 0) - (b.data[at] ?? 0)) < 4) continue;
        const pixel = Math.floor(at / 4);
        const column = pixel % a.width;
        const row = Math.floor(pixel / a.width);
        left = Math.min(left, column);
        right = Math.max(right, column + 1);
        top = Math.min(top, row);
        bottom = Math.max(bottom, row + 1);
      }
      return right === 0 ? null : { left, top, right, bottom };
    },
    [withIt.toString("base64"), without.toString("base64")],
  );
  if (!changed) throw new Error("Nothing of the highlight can be seen.");
  return {
    left: changed.left + x,
    top: changed.top + y,
    right: changed.right + x,
    bottom: changed.bottom + y,
  };
}
