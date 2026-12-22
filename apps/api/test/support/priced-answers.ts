import type { InvoiceModelAnswer } from "../../src/modules/documents/domain/extraction/invoice-wire-schema.js";
import type { PiModelAnswer } from "../../src/modules/documents/domain/extraction/pi-wire-schema.js";
import type { ModelCell } from "../../src/modules/documents/domain/extraction/po-model-schema.js";
import { hostilePo, segment } from "./segments.js";

// What an honest reader answers for a proforma invoice and an invoice laid on
// the fixture page of segments.ts (two lines of 50.00 and 25.00, a total of
// 75.00), with the amount due now and the balance on two pieces added to it.
// Synthetic data.

export const said = (text: string, ...at: string[]): ModelCell => ({
  text,
  at,
  certainty: "clear",
});

/** The fixture page with "30.00" as s25 and "45.00" as s26, below the total. */
export const withDue = () =>
  hostilePo(
    segment(25, 9, "30.00", [0.82, 0.45, 0.05, 0.02]),
    segment(26, 10, "45.00", [0.82, 0.49, 0.05, 0.02]),
  );

const lines = [
  {
    partNumber: said("ZZ-PART-1", "s14"),
    description: said("Synthetic widget", "s15"),
    quantity: said("10", "s16"),
    unitPrice: said("5.00", "s17"),
    amount: said("50.00", "s18"),
  },
  {
    partNumber: said("ZZ-PART-2", "s19"),
    description: said("Synthetic gadget", "s20"),
    quantity: said("2", "s21"),
    unitPrice: said("12.50", "s22"),
    amount: said("25.00", "s23"),
  },
] as const;

const common = {
  poNumber: said("PO-ZZ-1001", "s3"),
  customerName: said("Zarnoth Trading Ltd", "s1"),
  billTo: null,
  shipTo: null,
  incoterms: said("FOB Singapore", "s11"),
  paymentTerms: said("Net 30 days", "s13"),
  currency: said("USD", "s5"),
};

export function piAnswer(
  over: {
    amountDue?: ModelCell | null;
    balanceDue?: ModelCell | null;
    total?: ModelCell | null;
  } = {},
): PiModelAnswer {
  return {
    header: {
      piNumber: said("PO-ZZ-1001", "s3"),
      piDate: said("30 Oct 2026", "s4"),
      validUntil: null,
      ...common,
    },
    lines: [...lines],
    totals: {
      subtotal: null,
      tax: null,
      freight: null,
      total: "total" in over ? (over.total ?? null) : said("75.00", "s24"),
      amountDue:
        "amountDue" in over ? (over.amountDue ?? null) : said("30.00", "s25"),
      balanceDue:
        "balanceDue" in over ? (over.balanceDue ?? null) : said("45.00", "s26"),
    },
    warnings: [],
  };
}

export function invoiceAnswer(): InvoiceModelAnswer {
  return {
    header: {
      invoiceNumber: said("PO-ZZ-1001", "s3"),
      invoiceDate: said("30 Oct 2026", "s4"),
      dueDate: null,
      ...common,
    },
    lines: [...lines],
    totals: {
      subtotal: null,
      tax: null,
      freight: null,
      total: said("75.00", "s24"),
    },
    warnings: [],
  };
}
