import {
  DOCUMENT_FIELD_CERTAINTIES,
  PO_DOCUMENT_MODEL_WARNINGS,
} from "@orderpilot/shared";
import { z } from "zod";

// What a model may answer for a customer PO. Every key is required and null
// means "not printed", because strict endpoints refuse an optional key. There
// is no .min, .max, .regex or default for the same reason: the bounds are
// enforced by the assembler, and zod, not the provider, decides what is valid.
// Each object is written out, key by key: a loop over keys is a pattern the
// repository's Semgrep rules block, and a new key then fails to compile in the
// places that must name it.

/** A value as printed, the ids of the pieces it is printed in, and how sure the reader says it is. */
export const modelCellSchema = z
  .object({
    text: z.string(),
    at: z.array(z.string()),
    certainty: z.enum(DOCUMENT_FIELD_CERTAINTIES),
  })
  .nullable();
export type ModelCell = z.infer<typeof modelCellSchema>;

export const poModelAnswerSchema = z.object({
  header: z.object({
    customerName: modelCellSchema,
    customerNumber: modelCellSchema,
    poNumber: modelCellSchema,
    poDate: modelCellSchema,
    requiredDate: modelCellSchema,
    currency: modelCellSchema,
    incoterms: modelCellSchema,
    paymentTerms: modelCellSchema,
    billTo: modelCellSchema,
    shipTo: modelCellSchema,
    buyerContact: modelCellSchema,
  }),
  lines: z.array(
    z.object({
      partNumber: modelCellSchema,
      description: modelCellSchema,
      quantity: modelCellSchema,
      unitPrice: modelCellSchema,
      amount: modelCellSchema,
    }),
  ),
  totals: z.object({
    subtotal: modelCellSchema,
    tax: modelCellSchema,
    freight: modelCellSchema,
    total: modelCellSchema,
  }),
  warnings: z.array(z.enum(PO_DOCUMENT_MODEL_WARNINGS)),
});
export type PoModelAnswer = z.infer<typeof poModelAnswerSchema>;
