import type { Page } from "@playwright/test";
import {
  holdAnswers,
  holdFades,
  signInAs,
  storeNewDraft,
  storeOrder,
  watchFill,
} from "../src/index.js";
import { test } from "../src/picture.js";

// A page fills in (#729): while its records are on their way, a moment into
// the fade, and when they are there. Laid beside one another, the three show
// that nothing moves.

/** Of the 250 ms that a fade takes: the blocks and the words can both be seen. */
const INTO_THE_FADE_MS = 34;

/** What Support opens. Some addresses only a running stack can name. */
const PAGES: Readonly<
  Record<string, string | ((page: Page) => Promise<string>)>
> = {
  home: "/",
  orders: "/orders",
  order: "/orders/SO-0006",
  draft: async () => `/orders/${(await storeNewDraft()).orderNo}`,
  document: storeOrder,
  customer: "/master-data/customers/C-0006",
};

for (const { width, height, phone } of [
  { width: 1440, height: 900, phone: false },
  { width: 390, height: 844, phone: true },
]) {
  test.describe(`at ${String(width)}`, () => {
    test.use({
      viewport: { width, height },
      deviceScaleFactor: 2,
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: "no-preference",
    });

    for (const [name, address] of Object.entries(PAGES)) {
      test(name, async ({ page, picture }) => {
        // One sign-in may send ten files an hour.
        await signInAs(page, "SUPPORT", { fresh: address === storeOrder });
        const to = typeof address === "string" ? address : await address(page);
        await watchFill(page);
        const answers = await holdAnswers(page);
        await page.goto(to);
        await answers.arePending();
        await page.mouse.move(1, 1);
        await picture(`fill-${name}-1-waiting-${String(width)}`);
        await holdFades(page, INTO_THE_FADE_MS);
        await answers.come();
        await picture(`fill-${name}-2-fading-${String(width)}`, undefined, {
          held: true,
        });
        await picture(`fill-${name}-3-there-${String(width)}`);
      });
    }
  });
}
