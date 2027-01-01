import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// jsdom applies no stylesheet, so the page view's tests see only the data
// attributes the CSS reads. These read the CSS itself, as the code field's
// motion test does, for the two rules a browser alone would show failing.
const css = readFileSync(path.join(import.meta.dirname, "pdf.css"), "utf8");
// The paper's colours are declared once, in upload.css, for both kinds of page.
const paper = readFileSync(
  path.join(import.meta.dirname, "..", "upload.css"),
  "utf8",
);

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

  it("has no transition outside the no-preference block, and says so for the frame and for the page in it", () => {
    // index.css gives every change a moment where less motion is asked for, and
    // both are measured right after they changed: by a zoom and by a turn.
    for (const header of [".dx-paper-frame {", ".dx-paper {"]) {
      expect(block(css, header).inside, header).toMatch(
        /transition-property:\s*none/u,
      );
    }
    expect(motion().outside.match(/transition[\w-]*:[^;]*;/gu)).toEqual(
      Array.from({ length: 2 }, () => "transition-property: none;"),
    );
  });
});

describe("the page in its frame", () => {
  const beside = () =>
    block(css, "@container paper-columns (min-width: 54rem) {").inside;

  it("leaves the frame as wide as its place, though it may only be so tall", () => {
    expect(block(css, ".dx-paper-frame {").inside).toMatch(
      /^\s*width:\s*100%;/u,
    );
  });

  it("scrolls down beside the fields at 100 %, and never to the side, as the page is no wider than the bar leaves it", () => {
    expect(block(css, ".dx-paper {").inside).toMatch(/^\s*width:\s*100%;/u);
    const frame = block(beside(), ".dx-paper-frame {").inside;
    expect(frame).toMatch(/max-height:\s*var\(--viewer-tall\)/u);
    expect(frame).toMatch(/overflow:\s*hidden auto/u);
  });

  it("leaves the row of its controls on the screen over it, which a finger has taller", () => {
    expect(block(css, "@media (pointer: coarse) {").inside).toMatch(
      /--tools:\s*2\.75rem/u,
    );
    expect(block(css, "@media (min-width: 64rem) {").inside).toMatch(
      /--viewer-tall:[^;]*var\(--shown\) - var\(--tools\)/u,
    );
  });

  it("asks the columns for their room, and not the window", () => {
    expect(block(css, ".dx-paper-columns {").inside).toMatch(
      /container:\s*paper-columns \/ inline-size/u,
    );
    expect(beside()).toMatch(/grid-template-columns:/u);
    expect(beside()).toMatch(/position:\s*sticky/u);
  });

  it("keeps a drag past its side from being the browser's way back, and lets one past its top or its foot go on", () => {
    const frame = block(css, '.dx-paper-frame[data-zoomed="true"] {').inside;
    expect(frame).toMatch(/overscroll-behavior-x:\s*contain/u);
    expect(css.match(/overscroll-behavior/gu)).toHaveLength(1);
  });
});

describe("the outlines' lines", () => {
  // Colour is never alone: jsdom draws no line, so the pattern is read here.
  const styleOf = (header: string) =>
    /border-style:\s*(\w+)/u.exec(block(css, header).inside)?.[1];

  it("dashes a hidden outline and its legend swatch, and dots a rotated one and its swatch", () => {
    expect(styleOf(".dx-pdf-outline[data-hidden] {")).toBe("dashed");
    expect(styleOf(".dx-pdf-swatch[data-hidden] {")).toBe("dashed");
    expect(styleOf(".dx-pdf-outline[data-rotated] {")).toBe("dotted");
    expect(styleOf(".dx-pdf-swatch[data-rotated] {")).toBe("dotted");
  });

  it("draws a plain outline solid and faint, and a hidden one stronger", () => {
    const plain = block(css, ".dx-pdf-outline {").inside;
    expect(plain).toMatch(/border:\s*1px solid/u);
    expect(plain).toMatch(/opacity:\s*0\.35/u);
    const hidden = block(css, ".dx-pdf-outline[data-hidden] {").inside;
    expect(hidden).toMatch(/opacity:\s*0\.9/u);
  });
});

describe("the skeleton", () => {
  it("is laid over the page by a rule that outranks the shimmer's position: relative", () => {
    const rule = block(css, ".dx-pdf-skeleton.dx-shimmer {");
    expect(rule.inside).toMatch(/position:\s*absolute/);
    expect(rule.inside).toMatch(/inset:\s*0/);
  });
});

/** The relative luminance of a #rrggbb colour (WCAG 2.2). */
function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort(
    (x, y) => y - x,
  );
  return (high + 0.05) / (low + 0.05);
}

describe("the paper's colours", () => {
  /** Every custom property upload.css gives the paper, by name. */
  const colours = new Map(
    [...paper.matchAll(/--(paper-[a-z]+):\s*(#[0-9a-f]{6})/gu)].map((found) => [
      found[1] ?? "",
      found[2] ?? "",
    ]),
  );
  const colour = (name: string) => colours.get(name) ?? "";

  it("are written once, in upload.css, and pdf.css holds no colour of its own", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(css).not.toMatch(/--paper-[a-z]+:/u);
    const used = new Set(
      [...css.matchAll(/var\(--(paper-[a-z]+)\)/gu)].map((found) => found[1]),
    );
    expect([...used].sort()).toEqual([
      "paper-amber",
      "paper-grey",
      "paper-ink",
      "paper-white",
    ]);
    for (const name of used) expect(colour(name ?? ""), name).not.toBe("");
  });

  it("are declared for the sheet and for the legend's swatches, which sit outside it", () => {
    const header = block(
      paper,
      ".dx-page-sheet,\n.dx-pdf-sheet,\n.dx-pdf-swatch {",
    );
    for (const name of ["white", "ink", "amber", "grey"]) {
      expect(header.inside, name).toContain(`--paper-${name}:`);
    }
  });

  // Mixes a colour with the white behind it, as an opacity does on the sheet.
  const mixedOnWhite = (hex: string, opacity: number) =>
    `#${[1, 3, 5]
      .map((at) =>
        Math.round(
          Number.parseInt(hex.slice(at, at + 2), 16) * opacity +
            255 * (1 - opacity),
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;

  it("keep the paper's ink and amber at 3:1 or more on white, and the hidden outline at 0.9 opacity too", () => {
    const white = colour("paper-white");
    expect(contrast(colour("paper-ink"), white)).toBeGreaterThanOrEqual(3);
    expect(contrast(colour("paper-amber"), white)).toBeGreaterThanOrEqual(3);
    expect(
      contrast(mixedOnWhite(colour("paper-amber"), 0.9), white),
    ).toBeGreaterThanOrEqual(3);
  });

  it("leave the plain outline faint on purpose: it is decoration, between 2:1 and 3:1 at 0.35 opacity", () => {
    // The brief fixes the 0.35, so the plain outline is not held to 3:1; the
    // band keeps the figure the ADR states honest if either value moves.
    const ratio = contrast(
      mixedOnWhite(colour("paper-ink"), 0.35),
      colour("paper-white"),
    );
    expect(ratio).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(3);
  });
});
