import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor, sessionWithout } from "@/test/fixtures";
import { must } from "@/test/must";
import { OrderSkeleton } from "./OrderSkeleton";

beforeAll(async () => {
  await i18n.loadNamespaces(["components"]);
});

const waiting = (session = sessionFor("SUPPORT")) => {
  useSessionStore.getState().setSession(session);
  return render(<OrderSkeleton />).container;
};
const blocksOf = (within: Element) => [
  ...within.querySelectorAll('[data-slot="skeleton"]'),
];

describe("OrderSkeleton", () => {
  it("is announced once as loading, with its blocks hidden", () => {
    const blocks = blocksOf(waiting());
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading");
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it("shimmers, but for the rows of the order's lines: a table stays still", () => {
    const container = waiting();
    const lines = blocksOf(must(container.querySelector(".od-lines-scroll")));
    expect(lines.length).toBeGreaterThan(0);
    for (const block of blocksOf(container)) {
      expect(block.classList.contains("dx-shimmer")).toBe(
        !lines.includes(block),
      );
    }
  });

  it("has the nine steps of an order, each in its own place", () => {
    const steps = waiting().querySelectorAll(".jr > .jr-step");
    expect(steps).toHaveLength(9);
  });

  it.each([
    [1, "a role with tasks", sessionFor("SUPPORT")],
    [0, "one with none", sessionWithout("SUPPORT", "tasks.complete")],
  ])("keeps %i line for the person's own task: %s", (lines, _, session) => {
    expect(waiting(session).querySelectorAll(".dx-page-actions")).toHaveLength(
      lines,
    );
  });

  it("has no axe violation", async () => {
    expect(await axeViolations(waiting())).toEqual([]);
  });
});
