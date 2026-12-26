import { PI_DOCUMENT_MODEL_WARNINGS } from "@orderpilot/shared";
import { z } from "zod";
import type { ModelCell } from "./po-model-schema.js";
import {
  cellFromWire,
  wireCellSchema,
  wireFromCell,
} from "./po-wire-schema.js";
import type { SetAnswer } from "./set-answer.js";

// What a model is asked to fill for a proforma invoice (A-2, ADR 0096). The
// same rules as po-wire-schema.ts: every cell is the PO's wire cell, written
// once under $defs, with no union, no nullable, no optional key and no .min or
// .max (issues #584, #595 and #596), and each object is written out key by
// key, so a new key fails to compile where it is missed. The bank details a
// proforma invoice prints have no key: they are never a field (ADR 0096).

export const piWireAnswerSchema = z.object({
  header: z.object({
    piNumber: wireCellSchema,
    piDate: wireCellSchema,
    validUntil: wireCellSchema,
    poNumber: wireCellSchema,
    customerName: wireCellSchema,
    billTo: wireCellSchema,
    shipTo: wireCellSchema,
    incoterms: wireCellSchema,
    paymentTerms: wireCellSchema,
    currency: wireCellSchema,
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
    amountDue: wireCellSchema,
    balanceDue: wireCellSchema,
  }),
  warnings: z.array(z.enum(PI_DOCUMENT_MODEL_WARNINGS)),
});
export type PiWireAnswer = z.infer<typeof piWireAnswerSchema>;

/** The answer the pipeline reads: a cell that was not found is null. */
export type PiModelAnswer = SetAnswer<
  {
    readonly piNumber: ModelCell;
    readonly piDate: ModelCell;
    readonly validUntil: ModelCell;
    readonly poNumber: ModelCell;
    readonly customerName: ModelCell;
    readonly billTo: ModelCell;
    readonly shipTo: ModelCell;
    readonly incoterms: ModelCell;
    readonly paymentTerms: ModelCell;
    readonly currency: ModelCell;
  },
  {
    readonly partNumber: ModelCell;
    readonly description: ModelCell;
    readonly quantity: ModelCell;
    readonly unitPrice: ModelCell;
    readonly amount: ModelCell;
  },
  {
    readonly subtotal: ModelCell;
    readonly tax: ModelCell;
    readonly freight: ModelCell;
    readonly total: ModelCell;
    readonly amountDue: ModelCell;
    readonly balanceDue: ModelCell;
  },
  PiWireAnswer["warnings"][number]
>;

export function piAnswerFromWire(wire: PiWireAnswer): PiModelAnswer {
  const { header, totals } = wire;
  return {
    header: {
      piNumber: cellFromWire(header.piNumber),
      piDate: cellFromWire(header.piDate),
      validUntil: cellFromWire(header.validUntil),
      poNumber: cellFromWire(header.poNumber),
      customerName: cellFromWire(header.customerName),
      billTo: cellFromWire(header.billTo),
      shipTo: cellFromWire(header.shipTo),
      incoterms: cellFromWire(header.incoterms),
      paymentTerms: cellFromWire(header.paymentTerms),
      currency: cellFromWire(header.currency),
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
      amountDue: cellFromWire(totals.amountDue),
      balanceDue: cellFromWire(totals.balanceDue),
    },
    warnings: [...wire.warnings],
  };
}

/** The mock's way to answer in the form a model is asked for. */
export function piAnswerToWire(answer: PiModelAnswer): PiWireAnswer {
  const { header, totals } = answer;
  return {
    header: {
      piNumber: wireFromCell(header.piNumber),
      piDate: wireFromCell(header.piDate),
      validUntil: wireFromCell(header.validUntil),
      poNumber: wireFromCell(header.poNumber),
      customerName: wireFromCell(header.customerName),
      billTo: wireFromCell(header.billTo),
      shipTo: wireFromCell(header.shipTo),
      incoterms: wireFromCell(header.incoterms),
      paymentTerms: wireFromCell(header.paymentTerms),
      currency: wireFromCell(header.currency),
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
      amountDue: wireFromCell(totals.amountDue),
      balanceDue: wireFromCell(totals.balanceDue),
    },
    warnings: [...answer.warnings],
  };
}
