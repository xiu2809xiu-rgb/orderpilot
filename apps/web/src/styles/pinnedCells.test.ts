import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";

// A cell that stays in place while others go under it is never clear, and it
// has ONE plain colour. Two gradients on top of each other look the same, but
// no check can judge the contrast of the words on them (#737). jsdom draws
// nothing, so the style sheets are read; tokens.test.ts holds the two solid
// colours to the light and the accent of the rest of the row.

const src = path.join(import.meta.dirname, "..");

function sheets(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) return sheets(full);
    return name.endsWith(".css") ? [full] : [];
  });
}

/** Every rule of a style sheet: its selectors and what it says, comments left out. */
function rulesOf(file: string): { selectors: string; body: string }[] {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: must(m[1]).replace(/\s+/g, " ").trim(),
    body: must(m[2]).replace(/\s+/g, " ").trim(),
  }));
}

const LISTS = "components/common/data-table/data-table.css";
const ORDERS = "features/directions/screens/orders/orders.css";
const RECORDS = "features/master-data/record.css";

/** What the rule with these selectors says. */
function saysOf(file: string, selectors: string): string {
  const rule = rulesOf(path.join(src, file)).find(
    (one) => one.selectors === selectors,
  );
  return must(rule).body;
}

// The accent twice under the words of a chosen row left the quiet ones with
// 3.57 to 1 in the dark theme. A plain rule wins over any utility on the row.
describe("a row of a list", () => {
  it.each([
    [LISTS, ".dt-table tbody tr"],
    [ORDERS, ".od-table tbody tr"],
    [RECORDS, ".rec-table tbody tr"],
  ])("in %s, %s leaves its light to its cells", (file, selectors) => {
    expect(saysOf(file, selectors)).toContain("background: none;");
  });
});

describe("a cell that stays in place", () => {
  it.each([
    [LISTS, ".dt-table th.sticky, .dt-table td.sticky", "--dx-card-work-bg"],
    [
      LISTS,
      ".dt-table tbody tr:hover > :is(th, td).sticky",
      "--dx-hover-solid",
    ],
    [
      LISTS,
      ".dt-table tbody tr[data-selected] > :is(th, td).sticky",
      "--dx-selected-solid",
    ],
    [ORDERS, '.od-table [class~="sticky"]', "--dx-card-work-bg"],
    [
      ORDERS,
      '.od-table tbody tr:hover > [class~="sticky"]',
      "--dx-hover-solid",
    ],
    [
      ORDERS,
      '.od-table tbody tr[data-selected] > [class~="sticky"]',
      "--dx-selected-solid",
    ],
    [RECORDS, ".rec-table td.sticky", "--dx-card-work-bg"],
    [RECORDS, ".rec-table tbody tr:hover > td.sticky", "--dx-hover-solid"],
  ])("in %s, %s has one colour: %s", (file, selectors, token) => {
    expect([
      `background: var(${token});`,
      `background-color: var(${token});`,
    ]).toContain(saysOf(file, selectors));
  });

  it("is given no picture by any style sheet", () => {
    const drawn = sheets(src).flatMap((file) =>
      rulesOf(file)
        .filter(
          ({ selectors, body }) =>
            selectors.includes("sticky") &&
            /gradient|background-image/.test(body),
        )
        .map(({ selectors }) => `${path.relative(src, file)}: ${selectors}`),
    );
    expect(drawn).toEqual([]);
  });
});
