import { expect, type Page } from "@playwright/test";
import { axeFaults } from "./axe.js";
import { untilQuiet } from "./quiet.js";
import { takeProblems } from "./watch.js";

/** The two sizes every page must fit without scrolling sideways. */
export const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

/** Text written for developers, which a person should never read on a screen. */
const DEVELOPER_TEXT: readonly (readonly [RegExp, string])[] = [
  [/\bPlanned\b/, 'the word "Planned"'],
  [/Counts appear/i, "a placeholder subtitle"],
  [/coming soon|lorem ipsum|john doe/i, "placeholder text"],
  [/\b(TODO|FIXME)\b|it\.todo/, "a note to developers"],
  [/\bundefined\b|\bNaN\b|\[object Object\]/, "a broken value"],
  // Built from its code point, so this file holds no em dash itself.
  [new RegExp(String.fromCodePoint(0x2014)), "an em dash"],
];

/** A page with less text than this in its main region did not load its content. */
const MIN_MAIN_TEXT = 120;

/** Waits until the page has loaded its data and drawn its content. */
async function settle(page: Page): Promise<void> {
  await untilQuiet(page);
  const main = page.locator("main").or(page.locator("body")).first();
  await expect(main).toBeVisible();
  await expect
    .poll(async () => (await main.innerText()).trim().length, {
      message: "the page's main region should fill with content",
    })
    .toBeGreaterThanOrEqual(MIN_MAIN_TEXT);
}

/** Leaf text that is a translation key, such as "userMenu.signOut" or "audit:title". */
function rawKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const key = /^[a-z][a-zA-Z0-9]*(?:[.:][a-zA-Z0-9]+)+$/;
    // "invoice.pdf" has the same shape, so a file is told by how it ends.
    const file = /\.(?:csv|docx?|jpe?g|json|pdf|png|svg|txt|xlsx?|zip)$/i;
    // A page that is filtered by an audit action writes its name, which the address has too.
    const asked = new Set(new URLSearchParams(location.search).values());
    const found: string[] = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (el.children.length > 0 || el.closest("code,kbd,pre,samp")) continue;
      // Monospace text is an identifier shown on purpose, such as a
      // permission name under its plain label in the role matrix.
      if (getComputedStyle(el).fontFamily.toLowerCase().includes("mono")) {
        continue;
      }
      const text = el.textContent.trim();
      if (key.test(text) && !file.test(text) && !asked.has(text)) {
        found.push(text);
      }
    }
    return found;
  });
}

/** Runs in the page: whether it is drawn for a window of this width. */
async function isDrawnFor(width: number): Promise<boolean> {
  // Two frames, so the app has answered the width too.
  await new Promise((drawn) =>
    requestAnimationFrame(() => requestAnimationFrame(drawn)),
  );
  // One that ended can stay in the list: what a closed fold holds is not drawn,
  // so a transition in there is listed for as long as the fold is closed.
  const changing = document
    .getAnimations()
    .some(
      (motion) =>
        motion instanceof CSSTransition && motion.playState !== "finished",
    );
  return !changing && matchMedia(`(width: ${String(width)}px)`).matches;
}

/**
 * Gives the window a size, and waits until the page is drawn for it. The browser
 * takes a new size in its own time. Then every change of style runs as a
 * transition, with less motion too (0.01 ms, index.css), and a reading in its
 * first frame is the old value: a box as wide as the last window.
 */
async function resize(
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  await page.setViewportSize(size);
  await expect
    .poll(() => page.evaluate(isDrawnFor, size.width), {
      message: "the page should be drawn for the new size of the window",
    })
    .toBe(true);
}

/**
 * What scrolls sideways: the page, or the shell's main panel. The shell scrolls
 * inside `main`, so a page that is too wide for it leaves the document as wide
 * as the window (#376).
 */
async function sidewaysScrolls(page: Page): Promise<string[]> {
  const places = await page.evaluate(() => {
    const root = document.documentElement;
    const main = document.querySelector("main");
    // On the sign-in page `main` cuts off what runs past it: nothing scrolls.
    const scrolls = main && getComputedStyle(main).overflowX === "auto";
    return [
      { what: "the page", width: root.scrollWidth, room: window.innerWidth },
      ...(scrolls
        ? [
            {
              what: "the main panel",
              width: main.scrollWidth,
              room: main.clientWidth,
            },
          ]
        : []),
    ];
  });
  return places
    .filter(({ width, room }) => width > room + 1)
    .map(
      ({ what, width, room }) =>
        `${what} scrolls sideways (${String(width)} px wide, ${String(room)} px fit)`,
    );
}

/**
 * What the walk fails a page on, as one assertion: no console error, no CSP
 * violation, no response of 500 or more (or a 403 from the API), no text
 * addressed to developers, no sideways scroll at 1440 by 900 or at 390 by
 * 844, of the page or inside the shell's main panel, and at either size no fault
 * by axe's rules for WCAG 2.2 AA, nor words that axe could not judge (axe.ts).
 * Every problem is listed in the failure, not only the first.
 *
 * Call it after `page.goto`. It waits for the page to settle first, and puts
 * the viewport back as it was.
 */
export async function checkPage(page: Page): Promise<void> {
  await settle(page);
  const problems: string[] = [];
  const body = await page.locator("body").innerText();
  for (const [pattern, what] of DEVELOPER_TEXT) {
    const match = pattern.exec(body);
    if (match) problems.push(`${what} on the page: "${match[0]}"`);
  }
  for (const key of await rawKeys(page)) {
    problems.push(`a translation key on the page: "${key}"`);
  }

  const original = page.viewportSize();
  try {
    for (const size of SIZES) {
      await resize(page, size);
      const at = `at ${String(size.width)} by ${String(size.height)}`;
      const faults = [
        ...(await sidewaysScrolls(page)),
        ...(await axeFaults(page)),
      ];
      problems.push(...faults.map((fault) => `${at}: ${fault}`));
    }
  } finally {
    if (original) await page.setViewportSize(original);
  }

  problems.push(...takeProblems(page));
  expect(problems, `checkPage found problems on ${page.url()}`).toEqual([]);
}
