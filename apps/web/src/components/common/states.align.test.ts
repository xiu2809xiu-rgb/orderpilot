import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// jsdom has no layout, so the reading direction is guarded in the style sheet:
// the failure panel starts at the left, its trace id and buttons with it, and
// centred text is kept for the empty and denied states only. The look is
// measured in a browser (apps/e2e/tests/page-frame.spec.ts).

const css = readFileSync(
  path.join(import.meta.dirname, "states.css"),
  "utf8",
).replaceAll("\r\n", "\n");
const FAILURE = '.st-panel[data-variant="inline"][data-tone="danger"]';

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
}

describe("the dots of a state", () => {
  it("lie behind the words, inside the panel's own layer", () => {
    // They are placed (absolute), so without a layer of their own below the
    // words they are painted over them.
    expect(block(".st-panel > svg")).toContain("z-index: -1");
    expect(block(".st-panel")).toContain("isolation: isolate");
  });
});

describe("the failure panel reads left to right", () => {
  it("aligns the heading and the words to the left", () => {
    const rule = block(FAILURE);
    expect(rule).toContain("align-items: flex-start");
    expect(rule).toContain("text-align: left");
  });

  it("starts the trace id and the buttons at the left", () => {
    expect(block(`${FAILURE} .st-trace,\n${FAILURE} .st-actions`)).toContain(
      "justify-content: flex-start",
    );
  });

  it("keeps the base panel centred for empty and denied states", () => {
    expect(block(".st-panel")).toContain("text-align: center");
  });
});
