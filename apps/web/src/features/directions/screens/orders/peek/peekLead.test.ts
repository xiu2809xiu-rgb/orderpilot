import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { ALL_DONE, type OrderRow } from "../orderRow";
import { loadNamespaces, makeRow } from "../ordersTestKit";
import { peekLead, type PeekLead } from "./peekLead";

beforeAll(loadNamespaces);

const leadOf = (over: Partial<OrderRow>): PeekLead =>
  peekLead(makeRow(over), i18n.getFixedT("en", "directions-orders"), (role) =>
    i18n.t(`common:roles.${role}`),
  );

const onTime = { overdue: false, daysOverdue: 0, reason: null };
const SHORTAGE: Pick<OrderRow, "shortage" | "shortageCount"> = {
  shortage: {
    itemNo: "I-0190",
    ordered: "100",
    availableStock: "80",
    shortBy: "20",
  },
  shortageCount: 1,
};
const MISMATCH = {
  code: "sample-packing-list-mismatch",
  label: "Packing list differs from the PO",
};
/** An order entered here: the tracker has no row for it. */
const ENTERED: Partial<OrderRow> = {
  source: "stored",
  captureState: "submitted",
  status: null,
  ownerRole: null,
  workflowStatus: null,
  step: null,
  overdue: null,
};

interface Case {
  name: string;
  row: Partial<OrderRow>;
  sentence: string;
  late?: string;
  notes: string[];
}

const CASES: Case[] = [
  {
    name: "a late order",
    row: {
      ownerRole: "LOGISTICS",
      overdue: {
        overdue: true,
        daysOverdue: 10,
        reason: "Bill of lading was due on 17 Dec 2026",
      },
    },
    sentence: "10 days late, waiting on Logistics",
    late: "10 days late",
    notes: ["Bill of lading was due on 17 Dec 2026"],
  },
  {
    name: "one day late, with no reason given",
    row: { overdue: { overdue: true, daysOverdue: 1, reason: null } },
    sentence: "1 day late, waiting on Finance",
    late: "1 day late",
    notes: ["Waiting for payment"],
  },
  {
    name: "a late order with open exceptions and a shortage: the exceptions are the second line",
    row: { openExceptions: 2, ...SHORTAGE },
    sentence: "3 days late, waiting on Finance",
    late: "3 days late",
    notes: ["was due", "2 exceptions are open"],
  },
  {
    name: "a late order that is short: the shortage is the second line",
    row: { ...SHORTAGE },
    sentence: "3 days late, waiting on Finance",
    late: "3 days late",
    notes: ["was due", "Short by 20 of I-0190"],
  },
  {
    name: "an exception its status names already, said once",
    row: {
      overdue: onTime,
      ownerRole: "WAREHOUSE",
      status: MISMATCH,
      openExceptions: 1,
    },
    sentence: "Packing list differs from the PO, waiting on Warehouse",
    notes: [],
  },
  {
    name: "a second exception beside the one its status names",
    row: {
      overdue: onTime,
      ownerRole: "WAREHOUSE",
      status: MISMATCH,
      openExceptions: 2,
    },
    sentence: "Packing list differs from the PO, waiting on Warehouse",
    notes: ["2 exceptions are open"],
  },
  {
    name: "an exception its status names, on an order that is short as well",
    row: {
      overdue: onTime,
      ownerRole: "WAREHOUSE",
      status: MISMATCH,
      openExceptions: 1,
      ...SHORTAGE,
    },
    sentence: "Packing list differs from the PO, waiting on Warehouse",
    notes: ["Short by 20 of I-0190"],
  },
  ...(
    [
      ["sample-short-stock", "Short on stock"],
      ["sample-awb-overdue", "AWB is overdue"],
    ] as const
  ).map(([code, label]) => ({
    name: `the exception that "${label}" is, once`,
    row: { overdue: onTime, status: { code, label }, openExceptions: 1 },
    sentence: `${label}, waiting on Finance`,
    notes: [],
  })),
  {
    name: "an exception its status says nothing of",
    row: { overdue: onTime, openExceptions: 1 },
    sentence: "1 exception is open, waiting on Finance",
    notes: ["Waiting for payment"],
  },
  {
    name: "an exception its status says nothing of, on an order that is short as well",
    row: { overdue: onTime, openExceptions: 1, ...SHORTAGE },
    sentence: "1 exception is open, waiting on Finance",
    notes: ["Waiting for payment", "Short by 20 of I-0190"],
  },
  {
    name: "a short order",
    row: {
      overdue: onTime,
      ownerRole: "PRODUCT_MANAGER",
      status: { code: "sample-short-stock", label: "Short on stock" },
      ...SHORTAGE,
    },
    sentence: "Short on stock, waiting on Product manager",
    notes: ["Short by 20 of I-0190"],
  },
  {
    name: "a short order whose status says something else",
    row: { overdue: onTime, ...SHORTAGE },
    sentence: "Short on stock, waiting on Finance",
    notes: ["Waiting for payment", "Short by 20 of I-0190"],
  },
  {
    name: "an order that simply waits",
    row: { overdue: onTime },
    sentence: "Waiting on Finance",
    notes: ["Waiting for payment"],
  },
  {
    name: "a finished order",
    row: {
      overdue: onTime,
      step: ALL_DONE,
      status: { code: "sample-closed", label: "Closed" },
      ...SHORTAGE,
    },
    sentence: "Closed",
    notes: ["Every step is done"],
  },
  {
    name: "a finished order with an exception still open",
    row: {
      overdue: onTime,
      step: ALL_DONE,
      status: { code: "sample-closed", label: "Closed" },
      openExceptions: 1,
    },
    sentence: "Closed",
    notes: ["Every step is done", "1 exception is open"],
  },
  {
    name: "a draft, which is short",
    row: { ...ENTERED, captureState: "draft", ...SHORTAGE },
    sentence: "Draft, not submitted yet",
    notes: ["Short by 20 of I-0190"],
  },
  {
    name: "a void order, whatever it was short of",
    row: { ...ENTERED, captureState: "void", ...SHORTAGE },
    sentence: "This order is void",
    notes: [],
  },
  {
    name: "an order typed in here that no team has",
    row: ENTERED,
    sentence: "Not in the order flow",
    notes: ["No team has a task for it"],
  },
  {
    name: "an order typed in here that no team has, and that is short",
    row: { ...ENTERED, ...SHORTAGE },
    sentence: "Not in the order flow",
    notes: ["No team has a task for it", "Short by 20 of I-0190"],
  },
  {
    name: "an order entered here that a team has",
    row: {
      ...ENTERED,
      workflowStatus: "Fields confirmed",
      ownerRole: "PRODUCT_MANAGER",
    },
    sentence: "Waiting on Product manager",
    notes: ["Fields confirmed"],
  },
  {
    name: "a cancelled order: its stock is not a problem any more",
    row: { ...ENTERED, workflowStatus: "Cancelled", ...SHORTAGE },
    sentence: "Cancelled",
    notes: [],
  },
  {
    name: "a sample while the tracker does not answer",
    row: { status: null, ownerRole: null, step: null, overdue: null },
    sentence: "Waiting for payment",
    notes: [],
  },
  {
    name: "a short sample while the tracker does not answer",
    row: {
      status: null,
      ownerRole: null,
      step: null,
      overdue: null,
      ...SHORTAGE,
    },
    sentence: "Short on stock",
    notes: ["Waiting for payment", "Short by 20 of I-0190"],
  },
  {
    name: "a sample nothing is known of",
    row: {
      status: null,
      ownerRole: null,
      step: null,
      overdue: null,
      workflowStatus: null,
    },
    sentence: "Not started",
    notes: [],
  },
];

describe("the sentence the side panel opens with", () => {
  it.each(CASES)("says $name", ({ row, sentence, late, notes }) => {
    expect(leadOf(row)).toEqual({ sentence, late: late ?? null, notes });
  });

  it("never says that an order is on time: nothing here is measured against a promise", () => {
    for (const { row } of CASES) {
      const { sentence, notes } = leadOf(row);
      expect([sentence, ...notes].join(" ")).not.toMatch(/on time|on track/i);
    }
  });
});
