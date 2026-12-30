import { draftKindSchema } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { DraftSourceOrder } from "./draft-order.js";
import {
  DRAFT_FACT_LINES,
  DRAFT_FACTS_LABEL,
  DRAFT_INSTRUCTIONS,
  DraftPrompt,
  draftAnswerSchema,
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
    {
      itemNo: "I-0001",
      description: "27 inch monitor",
      quantity: "10",
      availableQuantity: "6",
    },
  ],
};

/**
 * An order as the service has it, with everything a draft must never see:
 * prices, amounts, terms, a bank detail, contacts, a note, and the state and
 * the team in our own words. It is assigned to the narrow type through a
 * variable, as the reader's own result is.
 */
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
  lines: [
    {
      ...base.lines[0],
      unitPrice: { masked: false, value: "125.00" },
      lineAmount: { masked: false, value: "1250.00" },
      unitPriceText: "125.00",
    },
  ],
};
const source: DraftSourceOrder = rich as unknown as DraftSourceOrder;

describe("DraftPrompt", () => {
  it("gives the model the order's facts and no price, total, term, bank detail, contact, note or word of our own steps", () => {
    const facts = prompt.factsOf("CUSTOMER_ORDER_UPDATE", source);
    const text = JSON.stringify(facts);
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
    expect(facts).toMatchObject({
      orderNo: "SO-20261225-0001",
      customerNo: "C-0001",
      customerPoReference: "PO-IN-4100",
      orderDate: "20 Dec 2026",
      status: "We are waiting for your payment.",
      shipping: "The expected ship date is 8 Jan 2027.",
    });
    expect(Object.keys(facts.lines[0] ?? {}).sort()).toEqual([
      "availableQuantity",
      "description",
      "itemNo",
      "quantity",
    ]);
  });

  it("says nothing of an order there is nothing to tell about", () => {
    const facts = prompt.factsOf("CUSTOMER_ORDER_UPDATE", {
      ...base,
      told: { status: null, shipping: null },
    });
    expect(facts).toMatchObject({ status: null, shipping: null });
  });

  it("keeps the state and the ship date out of a request to revise the PO", () => {
    const facts = prompt.factsOf("CUSTOMER_REVISE_PO", base);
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
    if (!line) throw new Error("the order has no line");
    const lines = [
      { ...line, quantity: "1500.00", availableQuantity: "1293.00" },
      { ...line, quantity: "2.50", availableQuantity: null },
    ];
    for (const kind of draftKindSchema.options) {
      expect(prompt.factsOf(kind, { ...base, lines }).lines).toMatchObject([
        { quantity: "1,500", availableQuantity: "1,293" },
        { quantity: "2.5", availableQuantity: null },
      ]);
    }
  });

  it("cuts a long order at the line limit", () => {
    const lines = Array.from({ length: DRAFT_FACT_LINES + 5 }, (_, n) => ({
      itemNo: `I-${String(n)}`,
      description: "Item",
      quantity: "1",
      availableQuantity: null,
    }));
    expect(
      prompt.factsOf("CUSTOMER_ORDER_UPDATE", { ...base, lines }).lines,
    ).toHaveLength(DRAFT_FACT_LINES);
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
