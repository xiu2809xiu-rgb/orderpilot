import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// A unit test cannot draw the ring. What it can say is where the rule sits in
// the style sheet, which decides whether it beats the `outline-none` on `main`:
// Tailwind puts its utilities and the base `:focus-visible` rule in cascade
// layers, and a rule outside every layer beats any layered rule whatever their
// order or specificity. The ring itself is checked in a browser
// (apps/e2e/tests/page-scroller.spec.ts).

const css = readFileSync(path.join(import.meta.dirname, "shell.css"), "utf8");

/** How deep in braces a position is: 0 means outside every at-rule and block. */
function depthAt(position: number): number {
  let depth = 0;
  for (const character of css.slice(0, position)) {
    if (character === "{") depth += 1;
    if (character === "}") depth -= 1;
  }
  return depth;
}

describe("the ring on the page's scroller", () => {
  const selector = ".dx-main[data-tab-focus]:focus-visible {";
  const start = css.indexOf(selector);

  it("is declared, and for a focus that came with Tab only", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(css).not.toMatch(/\.dx-main:focus-visible/);
  });

  it("sits outside every cascade layer and every at-rule, so it beats outline-none", () => {
    expect(css).not.toContain("@layer");
    expect(depthAt(start)).toBe(0);
  });

  it("draws the ring the scroll boxes draw", () => {
    const body = css.slice(start + selector.length, css.indexOf("}", start));
    expect(body).toContain("outline: 2px solid var(--ring);");
    expect(body).toContain("outline-offset: -2px;");
  });
});
