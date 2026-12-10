import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// jsdom applies no stylesheet, so the page view's tests see only the data
// attributes the CSS reads. These read the CSS itself, as the code field's
// motion test does, for the two rules a browser alone would show failing.
const css = readFileSync(path.join(import.meta.dirname, "pdf.css"), "utf8");

/** The text between the braces of the block that opens at `header`, and the css without that block. */
function block(source: string, header: string) {
  const start = source.indexOf(header);
  expect(start, header).toBeGreaterThanOrEqual(0);
  const open = start + header.length;
  let depth = 1;
  let at = open;
  while (depth > 0 && at < source.length) {
    if (source[at] === "{") depth += 1;
    if (source[at] === "}") depth -= 1;
    at += 1;
  }
  return {
    inside: source.slice(open, at - 1),
    outside: source.slice(0, start) + source.slice(at),
  };
}

describe("the page's fade", () => {
  const motion = () =>
    block(css, "@media (prefers-reduced-motion: no-preference) {");

  it("fades opacity by the fast motion token, and only for the canvas that asks for it", () => {
    const rule = block(motion().inside, '.dx-pdf-canvas[data-fade="true"] {');
    expect(rule.inside).toMatch(
      /transition:\s*opacity\s+var\(--motion-fast\)\s+var\(--ease-out\)/,
    );
  });

  it("has no transition outside the no-preference block", () => {
    expect(motion().outside).not.toContain("transition");
  });
});

describe("the skeleton", () => {
  it("is laid over the page by a rule that outranks the shimmer's position: relative", () => {
    const rule = block(css, ".dx-pdf-skeleton.dx-shimmer {");
    expect(rule.inside).toMatch(/position:\s*absolute/);
    expect(rule.inside).toMatch(/inset:\s*0/);
  });
});
