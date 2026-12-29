import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// What a unit test can say about the skeleton's shimmer without a layout: that
// the band moves by transform alone, at an even speed, from tokens, and that
// the reduced-motion rule removes it. What the browser computes under each
// setting is skeleton-shimmer.spec.ts, in apps/e2e.

const css = readFileSync(path.join(import.meta.dirname, "motion.css"), "utf8");

/** The text of one rule or at-rule: from its header to the brace that closes it. */
function block(header: string, from = 0): string {
  const start = css.indexOf(header, from);
  expect(start, `${header} is declared`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    if (css[i] === "}") depth -= 1;
    if (depth === 0) return css.slice(start, i + 1);
  }
  throw new Error(`${header} is never closed`);
}

describe("a part held back in motion.css", () => {
  const held = block('.dx-late[data-held="yes"],');

  it("is hidden from everybody, not only from sight", () => {
    // At an opacity of 0 alone a screen reader would still read it, and the
    // Tab key would still reach the buttons in it.
    expect(held).toContain("visibility: hidden;");
    expect(held).toContain("opacity: 0;");
  });

  it("goes at once and comes slowly", () => {
    expect(held).toContain("transition: none;");
    expect(block(".dx-late {")).toMatch(/transition:\s*opacity\s+var\(/);
  });

  it("waits for each block in what stands before it, unless it knows better", () => {
    expect(held).toMatch(
      /:has\(\[data-slot="skeleton"\], \.dx-bone\):not\(:has\(\[data-sample\]\)\)\s*~ \.dx-late:not\(\[data-held\], :focus-within\)/,
    );
  });

  it("asks of a block only what it is, not what it stands in", () => {
    // A condition on an ancestor inside of :has() is right on the page that
    // opens first and wrong on the next one: Chromium does not look again when
    // the element in front is a new one (page-fills.spec.ts presses its way).
    const asked = [...held.matchAll(/:has\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)];
    expect(asked).toHaveLength(2);
    for (const [, inside] of asked) expect(inside).not.toMatch(/ \*|:not\(|>/);
  });
});

describe("the skeleton shimmer in motion.css", () => {
  const band = block(".dx-shimmer::after {");

  it("sweeps with transform alone, never background-position", () => {
    const frames = block("@keyframes dx-shimmer");
    expect(frames).toContain("transform: translateX(-100%)");
    expect(frames).toContain("transform: translateX(100%)");
    expect(frames).not.toContain("background-position");
    expect(band).not.toContain("background-position");
    expect(band).not.toContain("background-size");
  });

  it("is linear, repeats, and sweeps in 1.4 to 1.8 seconds", () => {
    const animation =
      /animation:\s*dx-shimmer\s+([\d.]+)s\s+(\S+)\s+(\S+);/.exec(band);
    expect(animation, "the band has an animation").not.toBeNull();
    const [, seconds, timing, count] = animation ?? [];
    expect(Number(seconds)).toBeGreaterThanOrEqual(1.4);
    expect(Number(seconds)).toBeLessThanOrEqual(1.8);
    expect(timing).toBe("linear");
    expect(count).toBe("infinite");
  });

  it("takes its colour from a token, in light and dark, and has no hex colour", () => {
    expect(band).toContain("var(--foreground)");
    expect(band).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(band).not.toMatch(/\brgba?\(/);
  });

  it("is removed, not frozen, under reduced motion", () => {
    const reduced = block(
      "@media (prefers-reduced-motion: reduce) {",
      css.indexOf(".dx-shimmer::after"),
    );
    expect(reduced).toContain(".dx-shimmer::after");
    expect(reduced).toContain("display: none");
    expect(reduced).toContain("animation: none");
  });
});
