import { render, screen } from "@testing-library/react";
import type { Role } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { OrderSkeleton } from "./OrderSkeleton";

beforeAll(async () => {
  await i18n.loadNamespaces(["components"]);
});

const waitingAs = (role: Role) => {
  useSessionStore.getState().setSession(sessionFor(role));
  return render(<OrderSkeleton />).container;
};
const blocksOf = (within: Element) => [
  ...within.querySelectorAll('[data-slot="skeleton"]'),
];

describe("OrderSkeleton", () => {
  it("is announced once as loading, with its blocks hidden", () => {
    const blocks = blocksOf(waitingAs("SUPPORT"));
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading");
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it("shimmers, but for the rows of the order's lines: a table stays still", () => {
    const container = waitingAs("SUPPORT");
    const lines = blocksOf(must(container.querySelector(".od-lines-scroll")));
    expect(lines.length).toBeGreaterThan(0);
    for (const block of blocksOf(container)) {
      expect(block.classList.contains("dx-shimmer")).toBe(
        !lines.includes(block),
      );
    }
  });

  it("has the nine steps of an order, each in its own place", () => {
    const steps = waitingAs("SUPPORT").querySelectorAll(".jr > .jr-step");
    expect(steps).toHaveLength(9);
  });

  it.each([
    ["SUPPORT", 1],
    ["MANAGEMENT", 0],
  ] as const)(
    "as %s, keeps %i line for the person's own task",
    (role, lines) => {
      expect(waitingAs(role).querySelectorAll(".dx-page-actions")).toHaveLength(
        lines,
      );
    },
  );

  it("has no axe violation", async () => {
    expect(await axeViolations(waitingAs("SUPPORT"))).toEqual([]);
  });
});
