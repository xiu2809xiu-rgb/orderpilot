import { draftKindSchema } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { jsonSchemaOf } from "../../ai/domain/json-schema.js";
import { OutputGuard } from "../../ai/domain/output-guard.js";
import type { DraftSourceOrder } from "./draft-order.js";
import {
  DRAFT_FACT_LINES,
  DRAFT_FACTS_LABEL,
  DRAFT_INSTRUCTIONS,
  DraftPrompt,
  draftAnswerSchema,
  type UpdateFacts,
} from "./draft-prompt.js";

const prompt = new DraftPrompt();

const base: DraftSourceOrder = {
  orderNo: "SO-20261225-0001",
  customerNo: "C-0001",
  customerName: "Synthetic Trading Pte Ltd",
  customerPoReference: "PO-IN-4100",
  orderDate: "2026-12-20",
  told: {
    status: "We are waiting for your payment.",
    shipping: "The expected ship date is 8 Jan 2027.",
  },
  lines: [
    { itemNo: "I-0001", description: "27 inch monitor", quantity: "10" },
    { itemNo: "I-0002", description: "USB-C dock", quantity: "4" },
  ],
  short: [
    {
      itemNo: "I-0001",
      description: "27 inch monitor",
      ordered: "10",
      available: "6",
    },
  ],
};

/**
 * An order as the service has it, with everything a draft must never see:
 * prices, amounts, terms, a bank detail, contacts, a note, and the state and
 * the team in our own words. It is assigned to the narrow type through a
 * variable, as the reader's own result is.
 */
const priced = {
  unitPrice: { masked: false, value: "125.00" },
  lineAmount: { masked: false, value: "1250.00" },
  unitPriceText: "125.00",
};
const rich = {
  ...base,
  statusLabel: "Waiting for SPR approval",
  heldBy: "APPROVER",
  shipmentDate: "2027-01-08",
  total: "1250.00",
  amount: { masked: false, value: "1250.00" },
  currencyCode: "USD",
  prepaymentPercent: "30.00",
  paymentTerms: "Net 45 days",
  bankAccount: "SG00 0000 0000 0000 00",
  contactEmail: "buyer@example.com",
  contactPhone: "+65 0000 0000",
  customerNote: "Prefers the afternoon, ask for Mr Secret",
  lines: base.lines.map((line) => ({ ...line, ...priced })),
  short: base.short.map((item) => ({ ...item, ...priced })),
};
const source: DraftSourceOrder = rich;

const updateOf = (order: DraftSourceOrder): UpdateFacts => {
  const facts = prompt.factsOf("CUSTOMER_ORDER_UPDATE", order);
  if (facts.kind !== "CUSTOMER_ORDER_UPDATE") throw new Error("another kind");
  return facts;
};

describe("DraftPrompt", () => {
  it.each(draftKindSchema.options)(
    "gives the model of a %s no price, total, term, bank detail, contact, note or word of our own steps",
    (kind) => {
      const text = JSON.stringify(prompt.factsOf(kind, source));
      for (const forbidden of [
        "unitPrice",
        "lineAmount",
        "total",
        "amount",
        "1250",
        "125.00",
        "paymentTerms",
        "Net 45",
        "prepayment",
        "bank",
        "SG00",
        "contact",
        "buyer@example.com",
        "+65",
        "customerNote",
        "Mr Secret",
        "currency",
        "SPR",
        "APPROVER",
        "heldBy",
        "shipmentDate",
      ]) {
        expect(text, forbidden).not.toContain(forbidden);
      }
    },
  );

  it("gives an order update the order, what is on it and the sentences for the customer", () => {
    expect(prompt.factsOf("CUSTOMER_ORDER_UPDATE", source)).toEqual({
      kind: "CUSTOMER_ORDER_UPDATE",
      orderNo: "SO-20261225-0001",
      customerNo: "C-0001",
      customerName: "Synthetic Trading Pte Ltd",
      customerPoReference: "PO-IN-4100",
      orderDate: "20 Dec 2026",
      status: "We are waiting for your payment.",
      shipping: "The expected ship date is 8 Jan 2027.",
      lines: [
        { itemNo: "I-0001", description: "27 inch monitor", quantity: "10" },
        { itemNo: "I-0002", description: "USB-C dock", quantity: "4" },
      ],
    });
  });

  it("gives a request to revise the PO its ready words, and neither the state, the ship date nor what stock covers", () => {
    expect(prompt.factsOf("CUSTOMER_REVISE_PO", source)).toEqual({
      kind: "CUSTOMER_REVISE_PO",
      orderNo: "SO-20261225-0001",
      customerNo: "C-0001",
      customerName: "Synthetic Trading Pte Ltd",
      customerPoReference: "PO-IN-4100",
      orderDate: "20 Dec 2026",
      subject: "Please revise your order PO-IN-4100",
      reason:
        "Thank you for your order PO-IN-4100 (our reference SO-20261225-0001). We do not have enough stock for all of it:",
      canSupply: ["27 inch monitor (I-0001): you ordered 10, we can supply 6"],
      ask: "Please send us a revised PO with these quantities, under the same PO number and at the same prices.",
    });
  });

  it("gives a description without the marks that nobody sees, which the fence would take out", () => {
    const description = "27\u200b inch\r\n monitor";
    const [line] = base.lines;
    const [short] = base.short;
    if (!line || !short) throw new Error("the order has no short line");
    const order = {
      ...base,
      lines: [{ ...line, description }],
      short: [{ ...short, description }],
    };
    expect(updateOf(order).lines).toMatchObject([
      { description: "27 inch monitor" },
    ]);
    expect(prompt.factsOf("CUSTOMER_REVISE_PO", order)).toMatchObject({
      canSupply: ["27 inch monitor (I-0001): you ordered 10, we can supply 6"],
    });
  });

  it("says nothing of an order there is nothing to tell about", () => {
    const facts = updateOf({ ...base, told: { status: null, shipping: null } });
    expect(facts).toMatchObject({ status: null, shipping: null });
  });

  it("writes every date in words", () => {
    for (const kind of draftKindSchema.options) {
      const { text } = prompt.documentOf(prompt.factsOf(kind, base));
      expect(text, kind).toContain("20 Dec 2026");
      expect(text, kind).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    }
  });

  it("writes every quantity as on our screens", () => {
    const [line] = base.lines;
    const [short] = base.short;
    if (!line || !short) throw new Error("the order has no short line");
    const order = {
      ...base,
      lines: [
        { ...line, quantity: "1500.00" },
        { ...line, quantity: "2.50" },
      ],
      short: [{ ...short, ordered: "1500.00", available: "1293.00" }],
    };
    expect(updateOf(order).lines).toMatchObject([
      { quantity: "1,500" },
      { quantity: "2.5" },
    ]);
    expect(prompt.factsOf("CUSTOMER_REVISE_PO", order)).toMatchObject({
      canSupply: [
        "27 inch monitor (I-0001): you ordered 1,500, we can supply 1,293",
      ],
    });
  });

  it("cuts a long order at the line limit", () => {
    const lines = Array.from({ length: DRAFT_FACT_LINES + 5 }, (_, n) => ({
      itemNo: `I-${String(n)}`,
      description: "Item",
      quantity: "1",
    }));
    expect(updateOf({ ...base, lines }).lines).toHaveLength(DRAFT_FACT_LINES);
  });

  it("puts the facts in a labelled block and keeps the instructions free of them", () => {
    const facts = prompt.factsOf("CUSTOMER_REVISE_PO", base);
    const block = prompt.documentOf(facts);
    expect(block.label).toBe(DRAFT_FACTS_LABEL);
    expect(JSON.parse(block.text)).toEqual(facts);
    expect(DRAFT_INSTRUCTIONS).not.toContain(base.orderNo);
    expect(DRAFT_INSTRUCTIONS).toContain("at most 150 words");
  });

  it("tells the model what to write where the facts say nothing", () => {
    expect(DRAFT_INSTRUCTIONS).toContain(
      "When `status` is null, say that the order is being handled.",
    );
    expect(DRAFT_INSTRUCTIONS).toContain(
      "When `shipping` is null, write nothing about shipping.",
    );
  });

  it("tells the model to copy the quantities and to offer nothing besides", () => {
    expect(DRAFT_INSTRUCTIONS).toContain(
      "copy every line of `canSupply` exactly as it stands",
    );
    expect(DRAFT_INSTRUCTIONS).toContain("Write no other figure anywhere.");
    expect(DRAFT_INSTRUCTIONS).toContain(
      "offer no part shipment, no later delivery, no other item and no date",
    );
  });

  // Only these words keep terms and promises out: no check of the answer looks for them.
  it("tells the model to write no money, terms, bank details or links, and to promise nothing", () => {
    expect(DRAFT_INSTRUCTIONS).toContain(
      "Do not write an amount of money, payment terms, bank details, phone numbers or links, and do not promise anything beyond the facts.",
    );
  });

  it("asks for a subject of 1 to 150 characters and a body of 1 to 2,000", () => {
    expect(
      draftAnswerSchema.safeParse({ subject: "Hi", body: "Text" }).success,
    ).toBe(true);
    for (const bad of [
      { subject: "", body: "Text" },
      { subject: "x".repeat(151), body: "Text" },
      { subject: "Hi", body: "" },
      { subject: "Hi", body: "x".repeat(2001) },
      { subject: "Hi", body: "Te\u0000xt" },
      { subject: "H\u0000i", body: "Text" },
      { subject: "Hi", body: "   " },
      { subject: "Hi", body: "\n\n" },
    ]) {
      expect(draftAnswerSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("folds a line break in the subject into one line, as the stored draft needs", () => {
    const parsed = draftAnswerSchema.parse({
      subject: "Your order\r\nBcc: a@example.com",
      body: "Text",
    });
    expect(parsed.subject).toBe("Your order Bcc: a@example.com");
  });
});

describe("an answer to a request to revise the PO", () => {
  const two: DraftSourceOrder = {
    ...base,
    short: [
      ...base.short,
      {
        itemNo: "I-0002",
        description: "USB-C dock",
        ordered: "4",
        available: "0",
      },
    ],
  };
  const schema = prompt.answerSchemaFor(
    prompt.factsOf("CUSTOMER_REVISE_PO", two),
  );
  const MONITOR = "27 inch monitor (I-0001): you ordered 10, we can supply 6";
  const DOCK = "USB-C dock (I-0002): you ordered 4, we have none";
  const check = (
    body: string,
    subject = "Please revise your order",
    by = schema,
  ) => new OutputGuard(10_000).check(JSON.stringify({ subject, body }), by);
  /** What the model is told, with what is wrong between the two halves. */
  const told = (...problems: string[]) => ({
    ok: false,
    reason: "wrong-shape",
    problem: `The JSON did not match the required shape. ${problems.join("; ")}. Fix these and answer again with JSON only.`,
  });
  const LINES =
    "body: must hold every line of `canSupply` exactly as it stands";
  const FIGURE = "must hold no figure that the data block does not give";

  it("is taken with every line as it was given, however the text around them reads", () => {
    for (const body of [
      `Hello,\n- ${MONITOR}\n- ${DOCK}\nPlease send a revised PO.`,
      // A model may wrap a line or draw another mark before it.
      `Dear customer,\n* ${DOCK}\n* 27 inch monitor (I-0001):\n  you ordered 10, we can supply 6\nRegards`,
      `- ${MONITOR}.\n- ${DOCK}.`,
      // It may name the order as the data block does.
      `Your order PO-IN-4100 of 20 Dec 2026 (SO-20261225-0001, C-0001):\n- ${MONITOR}\n- ${DOCK}`,
    ]) {
      expect(check(body), body).toMatchObject({ ok: true });
    }
  });

  it("may write the customer's name and number with the figures in them, the number whole or cut", () => {
    const whole = `PO ${"7".repeat(70)}`;
    const by = prompt.answerSchemaFor(
      prompt.factsOf("CUSTOMER_REVISE_PO", {
        ...two,
        customerName: "Route 66 Computers",
        customerPoReference: whole,
      }),
    );
    const body = `Dear Route 66 Computers, your order ${whole}:\n- ${MONITOR}\n- ${DOCK}`;
    const subject = `Please revise your order ${whole.slice(0, 60)}`;
    expect(check(body, subject, by)).toMatchObject({ ok: true });
    expect(check(body.replace("66", "67"), subject, by)).toEqual(
      told(`body: ${FIGURE}`),
    );
  });

  it("is asked for again when it leaves a line out, and the model is told why", () => {
    expect(check(`- ${MONITOR}`)).toEqual(told(LINES));
  });

  it.each([
    ["changes a quantity", `- ${MONITOR.replace("6", "8")}\n- ${DOCK}`],
    ["puts a digit behind a quantity", `- ${MONITOR}0\n- ${DOCK}`],
    ["makes thousands of a quantity", `- ${MONITOR},000\n- ${DOCK}`],
    ["gives a quantity a fraction", `- ${MONITOR}.5\n- ${DOCK}`],
    ["says it in its own words", `We have 6 monitors.\n- ${DOCK}`],
  ])("is asked for again when it %s", (_, body) => {
    expect(check(body)).toEqual(told(LINES, `body: ${FIGURE}`));
  });

  it.each([
    [
      "gives another figure beside the right lines",
      `- ${MONITOR}\n- ${DOCK}\nThe other 4 follow in 2 weeks.`,
    ],
    [
      "gives the quantity once wrong and once right",
      `Not ${MONITOR}0.\n- ${MONITOR}\n- ${DOCK}`,
    ],
    [
      "writes a figure in other digits",
      `- ${MONITOR}\n- ${DOCK}\nOr \u0967\u0966 of them.`,
    ],
  ])("is asked for again when it %s", (_, body) => {
    expect(check(body)).toEqual(told(`body: ${FIGURE}`));
  });

  it("is asked for again when the subject has a figure of its own", () => {
    const body = `- ${MONITOR}\n- ${DOCK}`;
    expect(check(body, "Only 6 monitors for PO-IN-4100")).toEqual(
      told(`subject: ${FIGURE}`),
    );
    expect(check(body, "Please revise your order PO-IN-4100")).toMatchObject({
      ok: true,
    });
  });

  it("still has the limits of every answer", () => {
    expect(check(`- ${MONITOR}\n- ${DOCK}\n${"x".repeat(2000)}`)).toMatchObject(
      { ok: false, reason: "wrong-shape" },
    );
  });

  it("asks a provider for the same shape as every draft", () => {
    expect(jsonSchemaOf(schema)).toEqual(jsonSchemaOf(draftAnswerSchema));
  });

  it("holds an order update to none of this", () => {
    expect(
      prompt.answerSchemaFor(prompt.factsOf("CUSTOMER_ORDER_UPDATE", two)),
    ).toBe(draftAnswerSchema);
  });
});
