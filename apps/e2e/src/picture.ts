import type { Locator } from "@playwright/test";
import path from "node:path";
import { test as base } from "./fixtures.js";

/** Where a run leaves its pictures. The workflow keeps this folder. */
const PICTURES_DIR = path.resolve(import.meta.dirname, "../pictures-out");

/** The web app's key for the theme a person chose (apps/web, theme.ts). */
const THEME_KEY = "op-theme";

/** Where the stack reads its master data, as the workflow started it. */
export const PICTURE_SOURCE =
  process.env.PICTURE_SOURCE === "business-central"
    ? "business-central"
    : "synthetic";

export interface PictureFixtures {
  /**
   * Takes `<name>-<theme>.png` of the window as it stands. The page scrolls in
   * a panel of its own, so a full-page picture would cut it off: to show more,
   * give the set a taller viewport. With a `part` it takes that part alone:
   * with a `deviceScaleFactor` above 1, that shows a small thing large.
   *
   * Every movement is brought to its end first. `held` leaves it where the set
   * has stopped it, for a picture of something on its way.
   */
  readonly picture: (
    name: string,
    part?: Locator,
    options?: { held?: boolean },
  ) => Promise<void>;
}

/** The `test` of a picture set: each page opens in the theme of its project. */
export const test = base.extend<PictureFixtures>({
  picture: async ({ page }, use, { project }) => {
    const theme = project.name;
    await page.addInitScript(
      ({ key, value }) => {
        localStorage.setItem(key, value);
      },
      { key: THEME_KEY, value: theme },
    );
    await use(async (name, part, { held = false } = {}) => {
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await (part ?? page).screenshot({
        path: path.join(PICTURES_DIR, `${name}-${theme}.png`),
        animations: held ? "allow" : "disabled",
      });
    });
  },
});
