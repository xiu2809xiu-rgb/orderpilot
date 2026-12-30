import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { clearTheView } from "./clear-view.js";
import { showWholePage } from "./whole-page.js";

// The one place that runs axe in the browser tests: eslint.config.js holds that.

type Rule = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"][number];
type Spot = Rule["nodes"][number];

/** WCAG 2.2 AA, as axe tags it: every level A and AA rule up to 2.2. */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** What scrolls can be reached with the keyboard. */
const SCROLLER_RULE = "scrollable-region-focusable";

/**
 * axe passes over words of one letter, and signs such as the one for "not
 * equal", unless its contrast check is told not to. Its types leave `checks`
 * out; axe-faults.spec.ts shows that it is heard.
 */
const EVERY_SIGN = {
  resultTypes: ["violations", "incomplete"] as ("violations" | "incomplete")[],
  checks: {
    "color-contrast": { options: { ignoreLength: true, ignoreUnicode: false } },
  },
};

/**
 * axe on the page as it stands. The builder's older mode asks once, in the page
 * itself. The newer one opens a second page to put the answers of frames
 * together, of which the app has none, and takes twice as long for the same.
 */
const ask = (page: Page) =>
  new AxeBuilder({ page }).options(EVERY_SIGN).setLegacyMode();

/** One line for a rule: what it says, and the first places where it says so. */
function told(what: string, { id, help, nodes }: Rule): string {
  const places = nodes.slice(0, 5).map(({ target, html, any, all, none }) => {
    // Radix ids change between runs, so the element's own tag tells which it is.
    const tag = html.replace(/\s+/g, " ").slice(0, 160);
    const why = [...any, ...all, ...none][0]?.message ?? "";
    return `${target.join(" ")} ${tag} ${why}`;
  });
  const more = nodes.length - places.length;
  return `axe ${what} ${id} (${help}) at ${places.join("; ")}${more > 0 ? `; and ${String(more)} more` : ""}`;
}

/**
 * Words drawn in a gradient, whose colour axe cannot read. tokens.test.ts holds
 * the large ones at 3 to 1 along their whole length, and at 4.5 to 1 the two
 * inks that the light over an answer on its way passes between.
 */
function isMeasuredElsewhere({ html, any }: Spot): boolean {
  const tag = /^<[^>]*>/.exec(html)?.[0] ?? "";
  const { messageKey, expectedContrastRatio } = (any[0]?.data ?? {}) as {
    messageKey?: unknown;
    expectedContrastRatio?: unknown;
  };
  if (messageKey !== "bgGradient") return false;
  if (tag.includes("kit-shiny-text")) return true;
  return tag.includes("kit-gradient-text") && expectedContrastRatio === "3:1";
}

const selectorOf = ({ target }: Spot) => target.flat().join(" ");

/**
 * What axe could not judge, apart for what floats over the page and for the page
 * itself. Two kinds are left out: what an open dialog or menu keeps from
 * everybody, which Radix marks, and what stands outside `inside`.
 */
async function unjudged(page: Page, rules: Rule[], inside: string) {
  const selectors = rules.flatMap(({ nodes }) => nodes.map(selectorOf));
  const places = await page.evaluate(
    ([names, part]) => {
      const placeOf = (el: Element | null) => {
        if (el?.closest('[data-aria-hidden="true"]')) return "away";
        if (el && !el.closest(part)) return "away";
        for (let at = el; at; at = at.parentElement) {
          if (getComputedStyle(at).position === "fixed") return "floating";
        }
        return "page";
      };
      return names.map((name) => placeOf(document.querySelector(name)));
    },
    [selectors, inside] as const,
  );
  const at = (place: "floating" | "page") =>
    rules
      .map((rule) => ({
        ...rule,
        nodes: rule.nodes.filter(
          (spot) =>
            places[selectors.indexOf(selectorOf(spot))] === place &&
            !isMeasuredElsewhere(spot),
        ),
      }))
      .filter(({ nodes }) => nodes.length > 0);
  return { floating: at("floating"), inThePage: at("page") };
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
   * caller shows that Tab stays in the list.
   */
  menuOpen?: boolean;
}

/**
 * What is wrong with the page by the accessibility rules, one line for each
 * rule, and empty when nothing is. Words that axe could not judge are wrong too:
 * it says nothing of what lies under something else, on a picture or a gradient,
 * or out of sight in a box that scrolls. So the window grows to the whole page,
 * the view is cleared (clear-view.ts), and whatever is still left out counts.
 */
export async function axeFaults(
  page: Page,
  { inside = ":root", underThePointer, menuOpen = false }: Look = {},
): Promise<string[]> {
  const size = page.viewportSize();
  // Asked for first: in a window as tall as the page nothing is left to scroll.
  const boxes = await ask(page).withRules(SCROLLER_RULE).analyze();
  const faults = boxes.violations.map((rule) => told("finds", rule));
  await showWholePage(page);
  // Not before: the page moves under the pointer while its window grows.
  await underThePointer?.hover();
  // A list closes when its window changes size, and would then pass unseen.
  await expect(page.locator(inside).first()).toBeVisible();
  const view = await clearTheView(page);
  try {
    const look = () =>
      ask(page)
        .withTags(WCAG_TAGS)
        .disableRules([
          SCROLLER_RULE,
          ...(menuOpen ? ["aria-hidden-focus"] : []),
        ])
        .analyze();
    const { violations, incomplete } = await look();
    const { floating, inThePage } = await unjudged(page, incomplete, inside);
    let leftOut = inThePage;
    if (leftOut.length > 0) {
      await view.evaluate((it) => {
        it.hideFloats();
      });
      const again = await look();
      violations.push(...again.violations);
      leftOut = (await unjudged(page, again.incomplete, inside)).inThePage;
    }
    faults.push(...violations.map((rule) => told("finds", rule)));
    faults.push(
      ...[...floating, ...leftOut].map((rule) => told("cannot judge", rule)),
    );
  } finally {
    await view.evaluate((it) => {
      it.putBack();
    });
    if (size) await page.setViewportSize(size);
  }
  return [...new Set(faults)];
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
