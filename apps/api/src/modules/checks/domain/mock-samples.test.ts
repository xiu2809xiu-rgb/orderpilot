import {
  createSyntheticDataset,
  type SampleOrder,
} from "@orderpilot/synthetic-data";
import { renderDocument } from "@orderpilot/synthetic-documents";
import { beforeAll, describe, expect, it } from "vitest";
import {
  mockChecks,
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

// The check counted what had shipped, which is nothing until the goods leave,
// so SO-0041 had a "PL Qty" of 0 on two lines that its packing list prints in full.
describe("the packing list check of a sample order (#810)", () => {
  /** What a drawn packing list prints: the quantity of each line, and their total. */
  interface Printed {
    lines: string[];
    total: string | undefined;
  }

  const packed = dataset.orders.filter((order) =>
    order.documents.some((document) => document.type === "PACKING_LIST"),
  );
  const papers = new Map<string, Printed>();

  function checkOf(order: SampleOrder) {
    const check = mockChecks(
      order,
      dataset.asOf,
      dataset.customers,
      dataset.items,
    ).find((result) => result.pair?.to.type === "PACKING_LIST");
    if (!check) throw new Error(`${order.header.no} has no packing list check`);
    return check;
  }

  function printedOn(order: SampleOrder): Printed {
    const printed = papers.get(order.header.no);
    if (!printed) throw new Error(`${order.header.no} was not drawn`);
    return printed;
  }

  beforeAll(async () => {
    for (const order of packed) {
      const { fields } = await renderDocument(
        dataset,
        order.header.no,
        "PACKING_LIST",
      );
      // The paper prints "1,200" and a result holds "1200".
      const texts = (key: string) =>
        fields
          .filter((field) => field.key === key)
          .map((field) => field.text.replaceAll(",", ""));
      papers.set(order.header.no, {
        lines: texts("lines.quantity"),
        total: texts("totalQuantity")[0],
      });
    }
  });

  it("gives the quantity that the packing list prints on every line", () => {
    expect(packed.length).toBeGreaterThan(40);
    for (const order of packed) {
      expect(
        checkOf(order).lines?.map((line) => line.toQuantity),
        order.header.no,
      ).toEqual(printedOn(order).lines);
    }
  });

  it("gives the total that the packing list prints, beside the PO's own", () => {
    for (const order of packed) {
      const { expected, actual, evidence } = checkOf(order);
      const ordered = order.lines.reduce(
        (sum, line) => sum + Number(line.quantity),
        0,
      );
      const { total } = printedOn(order);
      expect([expected, actual], order.header.no).toEqual([
        String(ordered),
        total,
      ]);
      expect(
        evidence.map(({ documentType, value }) => [documentType, value]),
        order.header.no,
      ).toEqual([
        ["CUSTOMER_PO", String(ordered)],
        ["PACKING_LIST", total],
      ]);
    }
  });

  it("finds a difference on each line where the paper prints another quantity than the PO, and on no other", () => {
    const found = packed.flatMap((order) => {
      const { outcome, mismatches = [] } = checkOf(order);
      const differing = order.lines.flatMap((line, index) => {
        const printed = printedOn(order).lines[index];
        return printed === line.quantity
          ? []
          : [`${line.no}: ${line.quantity} to ${String(printed)}`];
      });
      expect(
        mismatches.map(
          (mismatch) =>
            `${mismatch.note.split(" ")[0] ?? ""}: ${mismatch.fromValue} to ${mismatch.toValue}`,
        ),
        order.header.no,
      ).toEqual(differing);
      expect(outcome, order.header.no).toBe(
        differing.length > 0 ? "fail" : "pass",
      );
      return differing.map((line) => `${order.header.no} ${line}`);
    });
    // One planted line on each of the six orders held by their packing list.
    expect(found).toHaveLength(6);
    expect(found).toContain("SO-0041 I-0217: 120 to 108");
  });
});
