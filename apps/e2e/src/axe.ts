import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { clearTheView } from "./clear-view.js";
import { KEPT_AWAY, withoutAnswer, wordsIn } from "./judged-words.js";

// The one place that runs axe in the browser tests: eslint.config.js holds that.

type Rule = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"][number];
type Spot = Rule["nodes"][number];

/** WCAG 2.2 AA, as axe tags it: every level A and AA rule up to 2.2. */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * axe passes over words of one letter, and signs such as the one for "not
 * equal", unless its contrast check is told not to. Its types leave `checks`
 * out; axe-faults.spec.ts shows that it is heard. It names what passes too, so
 * that a word without any answer can be told apart.
 */
const EVERY_WORD = {
  resultTypes: ["violations", "incomplete", "passes"] as (
    "violations" | "incomplete" | "passes"
  )[],
  checks: {
    "color-contrast": { options: { ignoreLength: true, ignoreUnicode: false } },
  },
};

const selectorOf = ({ target }: Spot) => target.flat().join(" ");

/** What axe's contrast check found at a place, which its types call unknown. */
const reading = ({ any }: Spot) =>
  (any[0]?.data ?? {}) as {
    messageKey?: unknown;
    expectedContrastRatio?: unknown;
  };

/** The first five, and how many more there are. */
function few(places: string[]): string {
  const more = places.length - 5;
  return `${places.slice(0, 5).join("; ")}${more > 0 ? `; and ${String(more)} more` : ""}`;
}

/** One line for a rule: what it says, and the first places where it says so. */
function told(what: string, { id, help, nodes }: Rule): string {
  const places = nodes.map((spot) => {
    // Radix ids change between runs, so the element's own tag tells which it is.
    const tag = spot.html.replace(/\s+/g, " ").slice(0, 160);
    const [why] = [...spot.any, ...spot.all, ...spot.none];
    return `${selectorOf(spot)} ${tag} ${why?.message ?? ""}`;
  });
  return `axe ${what} ${id} (${help}) at ${few(places)}`;
}

/** What axe leaves to a person to decide, where a test decides it. */
function isDecided(rule: string, spot: Spot, menuOpen: boolean): boolean {
  const tag = /^<[^>]*>/.exec(spot.html)?.[0] ?? "";
  if (rule === "target-size") {
    // The marks over a document's page are as large as the words they lie on.
    // Each does what its row in the list beside it does, which WCAG 2.5.8 takes
    // for enough: FieldsFound.test.tsx.
    return tag.includes("dx-box");
  }
  // A long list needs no stop for Tab while its arrow keys push it along.
  if (rule === "scrollable-region-focusable") return menuOpen;
  // Words drawn in a gradient, whose colour axe cannot read. tokens.test.ts
  // holds the large ones at 3 to 1 along their whole length, and at 4.5 to 1 the
  // two inks that the light over an answer on its way passes between.
  const { messageKey, expectedContrastRatio } = reading(spot);
  if (messageKey !== "bgGradient") return false;
  if (tag.includes("kit-shiny-text")) return true;
  return tag.includes("kit-gradient-text") && expectedContrastRatio === "3:1";
}

/**
 * What axe could not judge, less what does not count: what an open dialog or
 * menu keeps from everybody, and what stands outside `inside`.
 */
async function leftOpen(
  page: Page,
  rules: Rule[],
  { inside, menuOpen }: { inside: string; menuOpen: boolean },
): Promise<Rule[]> {
  const away = await page.evaluate(
    ([names, part, keptAway]) =>
      names.filter((name) => {
        const el = document.querySelector(name);
        return el && (!el.closest(part) || el.closest(keptAway));
      }),
    [
      rules.flatMap(({ nodes }) => nodes.map(selectorOf)),
      inside,
      KEPT_AWAY,
    ] as const,
  );
  return rules
    .map((rule) => ({
      ...rule,
      nodes: rule.nodes.filter(
        (spot) =>
          !away.includes(selectorOf(spot)) &&
          !isDecided(rule.id, spot, menuOpen),
      ),
    }))
    .filter(({ nodes }) => nodes.length > 0);
}

interface Look {
  /** Where every word has to be judged. A broken rule counts anywhere. */
  inside?: string;
  /**
   * The pointer rests on it meanwhile. The light of a row takes contrast from
   * its words, which no still page shows.
   */
  underThePointer?: Locator | undefined;
  /**
   * A select or a menu is open. Radix hides the rest of the page from a screen
   * reader meanwhile, and axe objects that its buttons could still take the
   * keyboard's place, which it says of no open dialog. They could not: the
   * caller shows that Tab stays in the list, and that the arrow keys reach all
   * of it.
   */
  menuOpen?: boolean;
}

/**
 * What is wrong with the page by the accessibility rules, one line for each
 * rule, and empty when nothing is.
 *
 * A word that axe did not judge is wrong too. It cannot tell what lies under
 * something else, or on a picture or a gradient, and it passes over what is out
 * of sight in a box that scrolls. So the view is cleared for it first
 * (clear-view.ts), and whatever it still leaves out counts, whether it says so
 * or not (judged-words.ts).
 */
export async function axeFaults(
  page: Page,
  { inside = ":root", underThePointer, menuOpen = false }: Look = {},
): Promise<string[]> {
  // A list that has closed, or never opened, does not pass unseen.
  await expect(page.locator(inside).first()).toBeVisible({ timeout: 2_000 });
  const putBack = await clearTheView(page);
  try {
    // Not before: a page that goes back to its start moves under the pointer.
    await underThePointer?.hover();
    const words = await wordsIn(page, inside);
    // The builder's older mode asks once, in the page itself. The newer one
    // opens a second page to put the answers of frames together, of which the
    // app has none, and takes twice as long for the same.
    const { violations, incomplete, passes } = await new AxeBuilder({ page })
      .options(EVERY_WORD)
      .setLegacyMode()
      .withTags(WCAG_TAGS)
      .disableRules(menuOpen ? ["aria-hidden-focus"] : [])
      .analyze();
    const answered = [...violations, ...incomplete, ...passes]
      .filter(({ id }) => id === "color-contrast")
      .flatMap(({ nodes }) => nodes)
      .map(selectorOf);
    const silent = await withoutAnswer(words, answered);
    const open = await leftOpen(page, incomplete, { inside, menuOpen });
    return [
      ...violations.map((rule) => told("finds", rule)),
      ...open.map((rule) => told("cannot judge", rule)),
      ...(silent.length > 0
        ? [`axe says nothing of the colour of ${few(silent)}`]
        : []),
    ];
  } finally {
    await putBack.evaluate((back) => {
      back();
    });
  }
}

/** One part of the page passes the rules in the light theme and in the dark. */
export async function expectNoAxeFaultsInBothThemes(
  page: Page,
  inside: string,
): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // The page follows its device a moment later, and has its new colours in
    // the frame after that.
    await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
    await page.evaluate(
      () =>
        new Promise((drawn) => {
          requestAnimationFrame(() => requestAnimationFrame(drawn));
        }),
    );
    await expectNoAxeFaults(page, inside);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The page passes the accessibility rules, with every word in `inside` judged. */
export async function expectNoAxeFaults(
  page: Page,
  inside: string,
  underThePointer?: Locator,
  { menuOpen = false }: { menuOpen?: boolean } = {},
): Promise<void> {
  expect(await axeFaults(page, { inside, underThePointer, menuOpen })).toEqual(
    [],
  );
}
