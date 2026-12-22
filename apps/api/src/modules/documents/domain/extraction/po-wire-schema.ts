import {
  DOCUMENT_FIELD_CERTAINTIES,
  PO_DOCUMENT_MODEL_WARNINGS,
} from "@orderpilot/shared";
import { z } from "zod";
import type { ModelCell, PoModelAnswer } from "./po-model-schema.js";

// What the model is asked to fill. It holds no union anywhere: Claude's
// structured outputs allow 16 parameters with union types in a request, and 20
// nullable cells made every read fail with HTTP 400 (issue #584). A cell the
// PO does not print is sent with found false, and poAnswerFromWire turns it
// back into the null that the assembler and everything after it expect.
// Each object is written out, key by key, as in po-model-schema.ts.

/** A value as printed, or found false and nothing else that counts. */
export const wireCellSchema = z.object({
  found: z.boolean(),
  text: z.string(),
  at: z.array(z.string()),
  certainty: z.enum(DOCUMENT_FIELD_CERTAINTIES),
});
export type WireCell = z.infer<typeof wireCellSchema>;

export const poWireAnswerSchema = z.object({
  header: z.object({
    customerName: wireCellSchema,
    customerNumber: wireCellSchema,
    poNumber: wireCellSchema,
    poDate: wireCellSchema,
    requiredDate: wireCellSchema,
    currency: wireCellSchema,
    incoterms: wireCellSchema,
    paymentTerms: wireCellSchema,
    billTo: wireCellSchema,
    shipTo: wireCellSchema,
    buyerContact: wireCellSchema,
  }),
  lines: z.array(
    z.object({
      partNumber: wireCellSchema,
      description: wireCellSchema,
      quantity: wireCellSchema,
      unitPrice: wireCellSchema,
      amount: wireCellSchema,
    }),
  ),
  totals: z.object({
    subtotal: wireCellSchema,
    tax: wireCellSchema,
    freight: wireCellSchema,
    total: wireCellSchema,
  }),
  warnings: z.array(z.enum(PO_DOCUMENT_MODEL_WARNINGS)),
});
export type PoWireAnswer = z.infer<typeof poWireAnswerSchema>;

export const cellFromWire = (cell: WireCell): ModelCell =>
  cell.found
    ? { text: cell.text, at: [...cell.at], certainty: cell.certainty }
    : null;

export const wireFromCell = (cell: ModelCell): WireCell =>
  cell === null
    ? { found: false, text: "", at: [], certainty: "unsure" }
    : {
        found: true,
        text: cell.text,
        at: [...cell.at],
        certainty: cell.certainty,
      };

/** The answer the pipeline reads: a cell that was not found is null. */
export function poAnswerFromWire(wire: PoWireAnswer): PoModelAnswer {
  const { header, totals } = wire;
  return {
    header: {
      customerName: cellFromWire(header.customerName),
      customerNumber: cellFromWire(header.customerNumber),
      poNumber: cellFromWire(header.poNumber),
      poDate: cellFromWire(header.poDate),
      requiredDate: cellFromWire(header.requiredDate),
      currency: cellFromWire(header.currency),
      incoterms: cellFromWire(header.incoterms),
      paymentTerms: cellFromWire(header.paymentTerms),
      billTo: cellFromWire(header.billTo),
      shipTo: cellFromWire(header.shipTo),
      buyerContact: cellFromWire(header.buyerContact),
    },
    lines: wire.lines.map((line) => ({
      partNumber: cellFromWire(line.partNumber),
      description: cellFromWire(line.description),
      quantity: cellFromWire(line.quantity),
      unitPrice: cellFromWire(line.unitPrice),
      amount: cellFromWire(line.amount),
    })),
    totals: {
      subtotal: cellFromWire(totals.subtotal),
      tax: cellFromWire(totals.tax),
      freight: cellFromWire(totals.freight),
      total: cellFromWire(totals.total),
    },
    warnings: [...wire.warnings],
  };
}

/** The mock's way to answer in the form a model is asked for. */
export function poAnswerToWire(answer: PoModelAnswer): PoWireAnswer {
  const { header, totals } = answer;
  return {
    header: {
      customerName: wireFromCell(header.customerName),
      customerNumber: wireFromCell(header.customerNumber),
      poNumber: wireFromCell(header.poNumber),
      poDate: wireFromCell(header.poDate),
      requiredDate: wireFromCell(header.requiredDate),
      currency: wireFromCell(header.currency),
      incoterms: wireFromCell(header.incoterms),
      paymentTerms: wireFromCell(header.paymentTerms),
      billTo: wireFromCell(header.billTo),
      shipTo: wireFromCell(header.shipTo),
      buyerContact: wireFromCell(header.buyerContact),
    },
    lines: answer.lines.map((line) => ({
      partNumber: wireFromCell(line.partNumber),
      description: wireFromCell(line.description),
      quantity: wireFromCell(line.quantity),
      unitPrice: wireFromCell(line.unitPrice),
      amount: wireFromCell(line.amount),
    })),
    totals: {
      subtotal: wireFromCell(totals.subtotal),
      tax: wireFromCell(totals.tax),
      freight: wireFromCell(totals.freight),
      total: wireFromCell(totals.total),
    },
    warnings: [...answer.warnings],
  };
}
