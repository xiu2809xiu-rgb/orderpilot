import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { type RecordShape, RecordSkeleton } from "./RecordSkeleton";

beforeAll(async () => {
  await i18n.loadNamespaces(["components"]);
});

/** What every kind of record says about itself, and no more. */
const LEAST: RecordShape = { sentence: 1, note: 0, rows: 1, folds: 1 };

const blocksOf = (within: Element) => [
  ...within.querySelectorAll('[data-slot="skeleton"]'),
];

describe("a record's page while it loads", () => {
  it("is announced once as loading, with its blocks hidden", () => {
    const { container } = render(<RecordSkeleton {...LEAST} />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading");
    const blocks = blocksOf(container);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it("shimmers, but for the rows of its list: a table stays still", () => {
    const { container } = render(
      <RecordSkeleton {...LEAST} line buttons={2} rows={3} folds={3} />,
    );
    const rows = [...must(container.querySelector(".rec-list")).children].slice(
      1,
    );
    expect(rows).toHaveLength(1 + 3);
    for (const block of blocksOf(container)) {
      expect(block.classList.contains("dx-shimmer")).toBe(
        !rows.some((row) => row.contains(block)),
      );
    }
  });

  it("has no axe violation", async () => {
    const { container } = render(
      <RecordSkeleton {...LEAST} line buttons={2} folds={3} />,
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});
