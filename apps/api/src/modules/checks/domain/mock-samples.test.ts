import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import {
  mockMatches,
  mockOverdue,
  mockTimeline,
  whatIsDue,
} from "./mock-samples.js";
import { sampleStepFor } from "./mock-status.js";

const dataset = createSyntheticDataset();
const endOfToday = Date.parse(`${dataset.asOf}T15:59:59Z`);

describe("the sample order page", () => {
  it("puts every step on or before today, in order", () => {
    for (const order of dataset.orders) {
      const times = mockTimeline(order, dataset.asOf).map((step) =>
        Date.parse(step.at),
      );
      for (const [index, at] of times.entries()) {
        expect(at, order.header.no).toBeLessThanOrEqual(endOfToday);
        if (index > 0) {
          expect(at, order.header.no).toBeGreaterThan(times[index - 1] ?? 0);
        }
      }
    }
  });

  // Every shipped order passed the packing list check, so it must not say a quantity differs.
  it("says a quantity differs only while the packing list check is the current step", () => {
    for (const order of dataset.orders) {
      for (const step of mockTimeline(order, dataset.asOf)) {
        if (step.effect.startsWith("A quantity differs")) {
          expect(step.current, order.header.no).toBe(true);
        }
      }
    }
  });

  it("writes the date in an overdue reason in words", () => {
    const reasons = dataset.orders
      .map((order) => mockOverdue(order, dataset.asOf).reason)
      .filter((reason): reason is string => reason !== null);
    expect(reasons.length).toBeGreaterThan(0);
    for (const reason of reasons) {
      expect(reason).toMatch(/was due on \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    }
  });

  // "Short on stock was due on 26 Dec 2026" was the line under an order's name.
  it("says what was due, never the state the order is in", () => {
    const late = dataset.orders.filter(
      (order) => mockOverdue(order, dataset.asOf).overdue,
    );
    const said = new Map(
      late.map((order) => [
        order.sampleScreenState,
        mockOverdue(order, dataset.asOf).reason,
      ]),
    );
    expect(said.size).toBeGreaterThan(3);
    for (const [state, reason] of said) {
      expect(reason).not.toContain(sampleStepFor(state).status.label);
      // Each state that can run late has words of its own.
      expect(reason, state).not.toContain("The next step");
    }
    expect(said.get("sample-awaiting-payment")).toMatch(/^Payment was due on/);
    expect(said.get("sample-packing-list-mismatch")).toMatch(
      /^Corrected packing list was due on/,
    );
  });

  it("names the transport document that has not come", () => {
    const waiting = dataset.orders.filter(
      (order) => order.scenario.kind === "awb-overdue",
    );
    expect(waiting.length).toBeGreaterThan(0);
    for (const order of waiting) {
      const due = (documentType: "AWB" | "BILL_OF_LADING") =>
        whatIsDue({
          ...order,
          scenario: {
            kind: "awb-overdue",
            documentType,
            dueDate: dataset.asOf,
            daysOverdue: 1,
          },
        });
      expect(due("AWB")).toBe("AWB");
      expect(due("BILL_OF_LADING")).toBe("Bill of lading");
    }
  });

  it("offers as a possible match only a record whose name starts with the same word", () => {
    const first = (name: string) => name.split(/\s+/)[0]?.toLowerCase();
    for (const order of dataset.orders) {
      for (const match of mockMatches(
        order,
        dataset.customers,
        dataset.items,
      )) {
        for (const possible of match.possibleMatches) {
          expect(possible.no).not.toBe(match.matchedNo);
          expect(first(possible.name)).toBe(first(match.matchedName ?? ""));
        }
      }
    }
  });
});
