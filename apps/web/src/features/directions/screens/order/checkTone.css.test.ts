import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  path.join(import.meta.dirname, "../orders/orders.css"),
  "utf8",
);

/** The declarations of the rule for one selector, whitespace squeezed. */
function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} is declared`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start)).replace(/\s+/g, " ").trim();
}

// The tones are drawn with the tokens the amber and red chips use, so the
// contrast test of the tokens covers them. A new colour here would escape it.
describe("the colours of a check on an order's page", () => {
  it.each([
    ['.od-view-count[data-alert="warning"]', "color: var(--warning)"],
    ['.od-view-count[data-alert="destructive"]', "color: var(--destructive)"],
    ['.od-doc-rules li[data-tone="warning"]', "color: var(--warning)"],
    ['.od-doc-rules li[data-tone="destructive"]', "color: var(--destructive)"],
  ])("draws %s with a token", (selector, declaration) => {
    expect(rule(selector)).toContain(declaration);
  });
});
