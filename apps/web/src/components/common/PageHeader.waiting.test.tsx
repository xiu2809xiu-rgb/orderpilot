import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";
import { DemoBadge, PageHeader } from ".";
import type { HeadWait } from "./HeadBlocks";

const head = (waiting?: HeadWait, line?: string) => (
  <PageHeader
    title="Exceptions"
    total={4}
    samples={13}
    meta={<DemoBadge kind="mock" />}
    {...(line ? { description: line } : {})}
    waiting={waiting}
  />
);
const blocks = () => [...document.querySelectorAll('[data-slot="skeleton"]')];
/** Whether words can be read: they are there, and under no block. */
const says = (words: string) => {
  const found = screen.queryByText(words);
  return found !== null && found.closest('[data-slot="skeleton"]') === null;
};

describe("a page's head whose numbers are on their way", () => {
  it.each([
    ["total", 2],
    ["samples", 3],
  ] as const)(
    "says its title, and stands grey blocks for the %s and the badge",
    (waiting, count) => {
      render(head(waiting));
      expect(screen.getByRole("heading", { name: "Exceptions" })).toBeVisible();
      expect(says("4")).toBe(false);
      expect(says("13 samples")).toBe(false);
      expect(says("Mock")).toBe(false);
      expect(blocks()).toHaveLength(count);
      for (const block of blocks()) {
        expect(block).toHaveAttribute("aria-hidden", "true");
        // Beside a title that is there already nothing runs through a block.
        expect(block).not.toHaveClass("dx-shimmer");
      }
    },
  );

  it("says all of it together once they are there, and leaves no block", () => {
    const { rerender } = render(head("samples"));
    const title = screen.getByRole("heading");
    rerender(head());
    expect(says("4")).toBe(true);
    expect(says("13 samples")).toBe(true);
    expect(says("Mock")).toBe(true);
    expect(blocks()).toEqual([]);
    // The same element: a title that was drawn anew would blink.
    expect(screen.getByRole("heading")).toBe(title);
  });

  it("makes the block of a badge as large as the badge, by its own words", () => {
    render(head("total"));
    const badge = must(blocks().at(-1));
    expect(badge).toHaveTextContent("Mock");
    expect(badge.firstElementChild).toHaveClass("invisible");
  });

  it("stands a block for the line of a record, but not for a line it has", () => {
    const { rerender } = render(head("record"));
    expect(document.querySelector(".dx-page-intro")).toBe(blocks().at(-1));
    expect(blocks().at(-1)).not.toHaveClass("dx-shimmer");
    rerender(head("record", "Part DEMO-1"));
    expect(says("Part DEMO-1")).toBe(true);
    expect(blocks()).toHaveLength(1);
  });
});
