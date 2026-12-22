import { PACKING_LIST_DOCUMENT_MODEL_WARNINGS } from "@orderpilot/shared";
import { z } from "zod";
import type { ModelCell } from "./po-model-schema.js";
import {
  cellFromWire,
  wireCellSchema,
  wireFromCell,
} from "./po-wire-schema.js";
import type { SetAnswer } from "./set-answer.js";

// What a model is asked to fill for a packing list (A-2, ADR 0096). The same
// rules as po-wire-schema.ts: every cell is the PO's wire cell, with no union,
// no nullable, no optional key and no .min or .max (issues #584 and #595), and
// each object is written out key by key, so a new key fails to compile where
// it is missed. A packing list prints no price and no currency, so the set has
// none. Cartons and weights are not fields (ADR 0096), so they have no cell.

export const packingListWireAnswerSchema = z.object({
  header: z.object({
    packingListNumber: wireCellSchema,
    packingListDate: wireCellSchema,
    poNumber: wireCellSchema,
    customerName: wireCellSchema,
    shipTo: wireCellSchema,
  }),
  lines: z.array(
    z.object({
      partNumber: wireCellSchema,
      description: wireCellSchema,
      quantity: wireCellSchema,
    }),
  ),
  totals: z.object({
    totalQuantity: wireCellSchema,
  }),
  warnings: z.array(z.enum(PACKING_LIST_DOCUMENT_MODEL_WARNINGS)),
});
export type PackingListWireAnswer = z.infer<typeof packingListWireAnswerSchema>;

/** The answer the pipeline reads: a cell that was not found is null. */
export type PackingListModelAnswer = SetAnswer<
  {
    readonly packingListNumber: ModelCell;
    readonly packingListDate: ModelCell;
    readonly poNumber: ModelCell;
    readonly customerName: ModelCell;
    readonly shipTo: ModelCell;
  },
  {
    readonly partNumber: ModelCell;
    readonly description: ModelCell;
    readonly quantity: ModelCell;
  },
  { readonly totalQuantity: ModelCell },
  PackingListWireAnswer["warnings"][number]
>;

export function packingListAnswerFromWire(
  wire: PackingListWireAnswer,
): PackingListModelAnswer {
  const { header, totals } = wire;
  return {
    header: {
      packingListNumber: cellFromWire(header.packingListNumber),
      packingListDate: cellFromWire(header.packingListDate),
      poNumber: cellFromWire(header.poNumber),
      customerName: cellFromWire(header.customerName),
      shipTo: cellFromWire(header.shipTo),
    },
    lines: wire.lines.map((line) => ({
      partNumber: cellFromWire(line.partNumber),
      description: cellFromWire(line.description),
      quantity: cellFromWire(line.quantity),
    })),
    totals: { totalQuantity: cellFromWire(totals.totalQuantity) },
    warnings: [...wire.warnings],
  };
}

/** The mock's way to answer in the form a model is asked for. */
export function packingListAnswerToWire(
  answer: PackingListModelAnswer,
): PackingListWireAnswer {
  const { header, totals } = answer;
  return {
    header: {
      packingListNumber: wireFromCell(header.packingListNumber),
      packingListDate: wireFromCell(header.packingListDate),
      poNumber: wireFromCell(header.poNumber),
      customerName: wireFromCell(header.customerName),
      shipTo: wireFromCell(header.shipTo),
    },
    lines: answer.lines.map((line) => ({
      partNumber: wireFromCell(line.partNumber),
      description: wireFromCell(line.description),
      quantity: wireFromCell(line.quantity),
    })),
    totals: { totalQuantity: wireFromCell(totals.totalQuantity) },
    warnings: [...answer.warnings],
  };
}
