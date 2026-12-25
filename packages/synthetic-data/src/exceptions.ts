import { addDecimal } from "@orderpilot/shared";
import { addDays, pastMomentOn } from "./dates.js";
import type { Journey } from "./journey.js";
import type { RecordNumberer } from "./records.js";
import type { SampleException, SampleOrder, SampleScenario } from "./types.js";

const QUANTITY_RULE = {
  ruleId: "mock.sample-quantity",
  ruleLabel: "Packing list quantity against the PO (sample result)",
  toleranceLabel: "Quantity difference in units (sample value)",
  toleranceValue: "0",
} as const;

/** "5.00" and "25" print the same way: no trailing zero decimals. */
function plain(value: string): string {
  return value.replace(/\.0+$/, "");
}

/** The word follows the number: "1 unit", "2 units". */
function counted(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

/** How far a packing list falls short of its PO, as the exception screens word it. */
export function shortfallText(count: number): string {
  return `${counted(count, "unit")} fewer than the PO`;
}

/**
 * The words of a PI price exception, kept in one place so a changed scenario
 * can say the same. The summary says what differs and never by how much: it
 * goes to every role that reads the queue, and the prices go only in the
 * values, which the queue masks for a role that may not see them (#291).
 */
export function priceMismatchText(
  scenario: Extract<SampleScenario, { kind: "pi-price-mismatch" }>,
): Pick<SampleException, "summary" | "expected" | "found" | "difference"> {
  return {
    summary: `Item ${scenario.itemNo}: the PI's unit price differs from the PO's`,
    expected: scenario.poPrice,
    found: scenario.piPrice,
    difference: `${addDecimal(scenario.piPrice, `-${scenario.poPrice}`)} USD a unit`,
  };
}

/**
 * Exceptions follow from each order's scenario, with the expected and found
 * values the screen shows: a packing list that disagrees with the PO, a
 * shipping document that is late, a PI price that differs from its PO. Some
 * closed orders carry one that was resolved on the way. These are stand-ins
 * for area 3's engine, which decides what a check is.
 */
export function makeExceptions(
  orders: readonly SampleOrder[],
  journeys: readonly Journey[],
  numberer: RecordNumberer,
  reference: string,
): SampleException[] {
  const rows: SampleException[] = [];
  orders.forEach((order, index) => {
    const journey = journeys[index];
    if (!journey) return;
    const base = {
      orderNo: order.header.no,
      customerNo: order.header.sellToCustomerNo,
      state: "OPEN" as const,
      resolvedAt: null,
    };
    const open = (
      when: string,
      extra: Omit<SampleException, keyof typeof base | "recordNo" | "openedAt">,
    ) =>
      rows.push({
        ...base,
        ...extra,
        recordNo: numberer.next("EXC", when),
        openedAt: pastMomentOn(when, 4 + (index % 4), reference),
      });
    const { scenario } = order;
    if (scenario.kind === "packing-list-mismatch") {
      const ordered = plain(scenario.ordered);
      const packed = plain(scenario.packed);
      open(journey.enteredOn, {
        ...QUANTITY_RULE,
        summary: `Item ${scenario.itemNo}: the packing list says ${packed}, the PO says ${ordered}`,
        expected: ordered,
        found: packed,
        difference: shortfallText(Number(ordered) - Number(packed)),
        fixBy: "SUPPORT",
      });
    } else if (scenario.kind === "awb-overdue") {
      const what = scenario.documentType === "AWB" ? "AWB" : "bill of lading";
      open(addDays(scenario.dueDate, 1), {
        ruleId: "mock.sample-awb-due",
        ruleLabel: "Shipping document received on time (sample result)",
        summary: `The ${what} was due on ${scenario.dueDate} and has not arrived`,
        expected: `Received by ${scenario.dueDate}`,
        found: "Not received",
        difference: `${counted(scenario.daysOverdue, "day")} late`,
        toleranceLabel: "Days late (sample value)",
        toleranceValue: "0",
        fixBy: "LOGISTICS",
      });
    } else if (scenario.kind === "pi-price-mismatch") {
      open(journey.enteredOn, {
        ruleId: "mock.sample-price",
        ruleLabel: "Unit price on the PI against the PO (sample result)",
        ...priceMismatchText(scenario),
        toleranceLabel: "Price difference in USD (sample value)",
        toleranceValue: "0.00",
        fixBy: "SUPPORT",
      });
    }
    // A quantity mismatch that was put right before the goods shipped.
    const first = order.lines[0];
    const packed = journey.done.packed;
    if (
      first &&
      packed &&
      journey.state === "sample-closed" &&
      journey.indexInState % 3 === 0
    ) {
      const ordered = plain(first.quantity);
      const found = String(Number(ordered) - 1);
      const openedAt = pastMomentOn(packed, 4, reference);
      rows.push({
        ...base,
        ...QUANTITY_RULE,
        recordNo: numberer.next("EXC", packed),
        summary: `Item ${first.no}: the packing list said ${found}, the PO says ${ordered}`,
        expected: ordered,
        found,
        difference: shortfallText(1),
        fixBy: "SUPPORT",
        state: "RESOLVED",
        openedAt,
        resolvedAt: pastMomentOn(packed, 8, reference),
      });
    }
  });
  return rows;
}
