import type { CheckResult } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  repeatsStage,
  statusSentence,
  type StatusInput,
} from "./statusSentence";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-orders", "common"]);
});

const t = i18n.getFixedT("en", "directions-orders");

const SHORT = {
  shortage: {
    itemNo: "I-0075",
    ordered: "1000.00",
    availableStock: "293.00",
    shortBy: "707.00",
  },
  shortageCount: 1,
  lines: [{ itemNo: "I-0075", description: "Samsung SSD 1 TB NVMe" }],
} as unknown as StatusInput["detail"];

const NO_SHORTAGE = {
  shortage: null,
  shortageCount: 0,
  lines: [],
} as unknown as StatusInput["detail"];

const input = (over: Partial<StatusInput>): StatusInput => ({
  detail: NO_SHORTAGE,
  checks: [],
  stageLabel: "Waiting for payment",
  ...over,
});

/** A check as the tracker sends it; only what the sentence reads is set. */
const check = (over: Partial<CheckResult>): CheckResult =>
  ({
    ruleLabel: "Label of the rule",
    outcome: "fail",
    ...over,
  }) as unknown as CheckResult;

const pairOf = (from: string, to: string) =>
  ({
    from: { type: from },
    to: { type: to },
  }) as unknown as CheckResult["pair"];

const PACKING_LIST = check({ pair: pairOf("CUSTOMER_PO", "PACKING_LIST") });
const PROFORMA = check({ pair: pairOf("CUSTOMER_PO", "PROFORMA_INVOICE") });

/** A price that is not the item catalogue's, which every sample order has and which comes before the papers. */
const CATALOGUE = check({
  ruleLabel: "Item Catalog and Unit Pricing against Business Central",
  chipKind: "warning",
  pair: pairOf("BUSINESS_CENTRAL", "BUSINESS_CENTRAL"),
});
const OVER_LIMIT = check({
  ruleLabel: "Customer Record against Business Central",
  chipKind: "destructive",
  pair: pairOf("BUSINESS_CENTRAL", "BUSINESS_CENTRAL"),
});

describe("statusSentence", () => {
  // ADR 0049, decision 2: a short order is held and the customer is asked to
  // revise the PO. Current Stage and Held at already say who has it and on
  // what stage, so the sentence names neither, only why.
  it("says why a short order is held, naming neither the team nor the step (ADR 0049)", () => {
    const sentence = statusSentence(t, input({ detail: SHORT }));
    expect(sentence).toBe("707 short on Samsung SSD 1 TB NVMe.");
    expect(sentence).not.toMatch(/With|Next|approv|request to buy/i);
  });

  it("names the item by its number when the lines do not carry it", () => {
    const detail = { ...SHORT, lines: [] } as unknown as StatusInput["detail"];
    expect(statusSentence(t, input({ detail }))).toContain(
      "707 short on I-0075.",
    );
  });

  it("counts the other short items in the right plural", () => {
    const two = {
      ...SHORT,
      shortageCount: 2,
    } as unknown as StatusInput["detail"];
    const three = {
      ...SHORT,
      shortageCount: 3,
    } as unknown as StatusInput["detail"];
    expect(statusSentence(t, input({ detail: two }))).toContain(
      "short on Samsung SSD 1 TB NVMe and 1 more item.",
    );
    expect(statusSentence(t, input({ detail: three }))).toContain(
      "short on Samsung SSD 1 TB NVMe and 2 more items.",
    );
  });

  const said = (...checks: CheckResult[]) =>
    statusSentence(t, input({ checks }));

  // SO-0041 on the demo data: the packing list says 108 where the PO says 120.
  it("names the two papers that differ, whatever failed before them", () => {
    expect(said(PACKING_LIST)).toBe("The packing list differs from the PO.");
    expect(said(CATALOGUE, OVER_LIMIT, PACKING_LIST)).toBe(
      "The packing list differs from the PO.",
    );
  });

  it.each([
    [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "The proforma invoice differs from the PO.",
    ],
    [
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "The sales invoice differs from the proforma invoice.",
    ],
    ["PACKING_LIST", "AWB", "The air waybill differs from the packing list."],
    [
      "PACKING_LIST",
      "BILL_OF_LADING",
      "The bill of lading differs from the packing list.",
    ],
  ])("has words for %s against %s", (from, to, words) => {
    expect(said(check({ pair: pairOf(from, to) }))).toBe(words);
  });

  // The page says one thing here and the Checks tab lists every failed check,
  // so the first pair of papers in the tracker's order is the one said.
  it("says only the first of two pairs of papers that differ", () => {
    expect(said(PACKING_LIST, PROFORMA)).toBe(
      "The packing list differs from the PO.",
    );
    expect(said(PROFORMA, PACKING_LIST)).toBe(
      "The proforma invoice differs from the PO.",
    );
  });

  // The card leaves out what only repeats the stage, so a second thing that is
  // wrong has to be the one said, or the head of the page would be silent on it.
  it("says the next reason when the stage's own name gives the first", () => {
    const under = (stageLabel: string, ...checks: CheckResult[]) =>
      statusSentence(t, input({ stageLabel, checks }));
    const AIR_WAYBILL = check({ pair: pairOf("PACKING_LIST", "AWB") });
    const stage = "Packing list differs from the PO";
    expect(under(stage, CATALOGUE, PACKING_LIST, AIR_WAYBILL)).toBe(
      "The air waybill differs from the packing list.",
    );
    expect(under(stage, CATALOGUE, OVER_LIMIT, PACKING_LIST)).toBe(
      "A check did not pass: Customer Record against Business Central.",
    );
    // With no other reason it stays the answer: the order is held by it.
    expect(under(stage, CATALOGUE, PACKING_LIST)).toBe(
      "The packing list differs from the PO.",
    );
    expect(under("Proforma invoice to send", PACKING_LIST, AIR_WAYBILL)).toBe(
      "The packing list differs from the PO.",
    );
  });

  it("says nothing of a check against Business Central that is only a warning, and names one that is a failure", () => {
    expect(said(CATALOGUE)).toBe("");
    expect(said(CATALOGUE, OVER_LIMIT)).toBe(
      "A check did not pass: Customer Record against Business Central.",
    );
  });

  it("says a rule it does not know by its label", () => {
    expect(said(check({ ruleLabel: "Label of a new rule" }))).toBe(
      "A check did not pass: Label of a new rule.",
    );
  });

  it.each(["pass", "pending", "overdue"] as const)(
    "says nothing of a check that is %s",
    (outcome) => {
      expect(said({ ...PACKING_LIST, outcome })).toBe("");
      expect(said({ ...OVER_LIMIT, outcome })).toBe("");
    },
  );

  it("says the shortage, not a failed check, when the order has both", () => {
    expect(
      statusSentence(t, input({ detail: SHORT, checks: [PACKING_LIST] })),
    ).toBe("707 short on Samsung SSD 1 TB NVMe.");
  });

  it("says nothing with no shortage and no check: Current Stage and Held at already say who has it and on what stage", () => {
    expect(said()).toBe("");
  });

  it("words a shortage as stock information, with no team asked, when nothing holds the order", () => {
    expect(statusSentence(t, input({ detail: SHORT, asStock: true }))).toBe(
      "Stock today: 707 short on Samsung SSD 1 TB NVMe. No team has been asked to hold this order.",
    );
    const two = {
      ...SHORT,
      shortageCount: 3,
    } as unknown as StatusInput["detail"];
    expect(statusSentence(t, input({ detail: two, asStock: true }))).toBe(
      "Stock today: 707 short on Samsung SSD 1 TB NVMe and 2 more items. No team has been asked to hold this order.",
    );
    const one = {
      ...SHORT,
      shortageCount: 2,
    } as unknown as StatusInput["detail"];
    expect(statusSentence(t, input({ detail: one, asStock: true }))).toBe(
      "Stock today: 707 short on Samsung SSD 1 TB NVMe and 1 more item. No team has been asked to hold this order.",
    );
  });

  it("says after the shortage what an order held for its stock alone waits for", () => {
    expect(statusSentence(t, input({ detail: SHORT, waitsForPo: true }))).toBe(
      "707 short on Samsung SSD 1 TB NVMe. On hold until the customer sends a revised PO.",
    );
  });

  it("still says what the order waits for once the stock would cover it", () => {
    expect(statusSentence(t, input({ waitsForPo: true }))).toBe(
      "On hold until the customer sends a revised PO.",
    );
  });

  it("leaves out what only repeats the stage beside what the order waits for", () => {
    const waiting = (...checks: CheckResult[]) =>
      statusSentence(
        t,
        input({
          stageLabel: "Packing list differs from the PO",
          waitsForPo: true,
          checks,
        }),
      );
    expect(waiting(PACKING_LIST)).toBe(
      "On hold until the customer sends a revised PO.",
    );
    expect(waiting(PACKING_LIST, PROFORMA)).toBe(
      "The proforma invoice differs from the PO. On hold until the customer sends a revised PO.",
    );
  });

  it("says nothing as stock information when no line is short, and reads no check", () => {
    expect(
      statusSentence(t, input({ asStock: true, checks: [PACKING_LIST] })),
    ).toBe("");
  });
});

describe("repeatsStage", () => {
  it.each([
    [
      "The packing list differs from the PO.",
      "Packing list differs from the PO",
      true,
    ],
    // The stage names another paper, or only the step: then the sentence is news.
    [
      "The proforma invoice differs from the PO.",
      "Packing list differs from the PO",
      false,
    ],
    [
      "The proforma invoice differs from the PO.",
      "Proforma invoice to send",
      false,
    ],
    ["707 short on Samsung SSD 1 TB NVMe.", "Short on stock", false],
  ])("says of %j under %j: %s", (sentence, stage, repeats) => {
    expect(repeatsStage(sentence, stage)).toBe(repeats);
  });
});
