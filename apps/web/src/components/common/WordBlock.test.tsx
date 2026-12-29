import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";
import { WordBlock } from "./WordBlock";

const draw = (still?: boolean) => {
  render(
    <p data-testid="line">
      <WordBlock still={still} className="w-32" />
    </p>,
  );
  const line = screen.getByTestId("line");
  return { line, block: must(line.querySelector('[data-slot="skeleton"]')) };
};

describe("a grey block in the line of its words", () => {
  it("gives the line a text, so that it is as high as the words will be and stands on their baseline", () => {
    const { line, block } = draw();
    expect(line.textContent).toBe("\u200b");
    expect(must(line.firstChild).nodeType).toBe(Node.TEXT_NODE);
    // In the line, not a line of its own, and as wide as it was told.
    expect(block).toHaveClass("inline-block", "align-middle", "h-4", "w-32");
  });

  it("is not read out", () => {
    expect(draw().block).toHaveAttribute("aria-hidden", "true");
  });

  it("shimmers, but not in a table or a list", () => {
    expect(draw().block).toHaveClass("dx-shimmer");
    cleanup();
    expect(draw(true).block).not.toHaveClass("dx-shimmer");
  });
});
