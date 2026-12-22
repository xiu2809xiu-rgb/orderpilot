import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { jsonSchemaOf } from "../../../ai/domain/json-schema.js";
import {
  invoiceAnswerFromWire,
  invoiceAnswerToWire,
  invoiceWireAnswerSchema,
  type InvoiceModelAnswer,
} from "./invoice-wire-schema.js";

const cell = { text: "x", at: ["s1"], certainty: "probable" as const };

const answer: InvoiceModelAnswer = {
  header: {
    invoiceNumber: cell,
    invoiceDate: null,
    dueDate: null,
    poNumber: cell,
    customerName: cell,
    billTo: null,
    shipTo: null,
    incoterms: null,
    paymentTerms: null,
    currency: cell,
  },
  lines: [
    {
      partNumber: cell,
      description: null,
      quantity: cell,
      unitPrice: cell,
      amount: null,
    },
  ],
  totals: {
    subtotal: null,
    tax: null,
    freight: null,
    total: cell,
  },
  warnings: ["other"],
};

/** A cell as long as the size estimate behind ADR 0096 decision 3 writes it. */
const longCell = (text: string, pieces: number) => ({
  found: true,
  text,
  at: Array.from({ length: pieces }, (_, n) => `s${String(400 + n)}`),
  certainty: "clear" as const,
});

/** The values of that estimate: a one-row description of 37 characters, and on every fourth line a two-row one of 66 characters citing two pieces. */
const longLine = (index: number) => ({
  partNumber: longCell("HDWZZ0120EZSTA", 1),
  description:
    index % 4 === 3
      ? longCell(
          "TP-Link Wireless Access Point Wi-Fi 6\nCeiling Mount Dual Band 2x2",
          2,
        )
      : longCell("TP-Link Wireless Access Point Wi-Fi 6", 1),
  quantity: longCell("120", 1),
  unitPrice: longCell("98.23", 1),
  amount: longCell("10,214.92", 1),
});

const address = longCell(
  "Dhaka Digital Solutions Limited\nHouse 12 Road 5 Gulshan\nDhaka 1212\nBangladesh",
  4,
);
const money = longCell("10,214.92", 1);

const fullAnswer = (lines: number) => ({
  header: {
    invoiceNumber: longCell("PI-20260707-0041", 1),
    invoiceDate: longCell("07 Jul 2026", 1),
    dueDate: longCell("07 Jul 2026", 1),
    poNumber: longCell("PI-20260707-0041", 1),
    customerName: longCell("Dhaka Digital Solutions Limited", 1),
    billTo: address,
    shipTo: address,
    incoterms: longCell("FOB Singapore", 1),
    paymentTerms: longCell("FOB Singapore", 1),
    currency: longCell("FOB Singapore", 1),
  },
  lines: Array.from({ length: lines }, (_, index) => longLine(index)),
  totals: {
    subtotal: money,
    tax: money,
    freight: money,
    total: money,
  },
  warnings: [] as string[],
});

describe("the wire answer of extract-invoice", () => {
  it("turns found false into null and keeps a found cell whole, in both directions", () => {
    const wire = invoiceWireAnswerSchema.parse(invoiceAnswerToWire(answer));
    expect(wire.header.invoiceDate.found).toBe(false);
    expect(invoiceAnswerFromWire(wire)).toEqual(answer);
  });

  it("ignores the text, the pieces and the certainty of a cell that is not found", () => {
    const wire = invoiceAnswerToWire(answer);
    const noisy = {
      ...wire,
      header: {
        ...wire.header,
        shipTo: {
          found: false,
          text: "made up",
          at: ["s9"],
          certainty: "clear",
        },
      },
    };
    expect(
      invoiceAnswerFromWire(invoiceWireAnswerSchema.parse(noisy)).header.shipTo,
    ).toBeNull();
  });

  it("holds no union, no nullable and no bound a provider refuses", () => {
    const text = JSON.stringify(jsonSchemaOf(invoiceWireAnswerSchema));
    expect(text).not.toContain("anyOf");
    expect(text).not.toContain('"null"');
    for (const word of ["minLength", "maxLength", "maxItems", "minimum"]) {
      expect(text).not.toContain(word);
    }
  });

  it("answers in the order of the set's own keys, and no bank key", () => {
    const wire = invoiceAnswerToWire(answer);
    const set = DOCUMENT_FIELD_SETS.SALES_INVOICE;
    expect(Object.keys(wire.header)).toEqual([...set.headerKeys]);
    expect(Object.keys(wire.lines[0] ?? {})).toEqual([...set.lineKeys]);
    expect(Object.keys(wire.totals)).toEqual([...set.totalKeys]);
    expect(JSON.stringify(wire).toLowerCase()).not.toContain("bank");
  });

  it("keeps a full answer at the set's line limit of 30 under 15,000 characters, written compactly (S11)", () => {
    const set = DOCUMENT_FIELD_SETS.SALES_INVOICE;
    expect(set.maxLines).toBe(30);
    const parsed = invoiceWireAnswerSchema.parse(fullAnswer(set.maxLines));
    expect(parsed.lines).toHaveLength(30);
    expect(JSON.stringify(parsed).length).toBeLessThan(15_000);
  });

  it("would not keep 40 lines under the bound: the limit of 30 is what holds it (S11)", () => {
    const parsed = invoiceWireAnswerSchema.parse(fullAnswer(40));
    expect(JSON.stringify(parsed).length).toBeGreaterThan(15_000);
  });
});
