import { resolve } from "node:path";
import { z } from "zod";
import type { InvoiceModelAnswer } from "../../src/modules/documents/domain/extraction/invoice-wire-schema.js";
import type { PackingListModelAnswer } from "../../src/modules/documents/domain/extraction/packing-list-wire-schema.js";
import type { PiModelAnswer } from "../../src/modules/documents/domain/extraction/pi-wire-schema.js";
import type {
  PoModelAnswer,
  ModelCell,
} from "../../src/modules/documents/domain/extraction/po-model-schema.js";
import type {
  Box,
  IndexedPage,
  Segment,
} from "../../src/modules/documents/domain/text-layer.js";

// A perfect reader's answer for a demo PO, made from its ground-truth file and
// the pages of its text layer. Step 8 of plan #486 reuses it, so the accuracy
// check has a ceiling to compare a real model with. The demo files are read
// from the web app's folder: the API does not depend on
// packages/synthetic-documents, and adding that would break the Docker deps
// stage.

export const DEMO_DIRECTORY = resolve(
  import.meta.dirname,
  "../../../web/public/demo-documents",
);

const truthSchema = z.object({
  fields: z.array(
    z.object({
      key: z.string(),
      id: z.string(),
      lineIndex: z.number().int().nullable(),
      value: z.string(),
      text: z.string(),
      page: z.number().int().min(1),
      box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    }),
  ),
});

/** The fields of a ground-truth file, the only part of it that the check reads. */
export type DemoTruth = z.infer<typeof truthSchema>;
export type TruthField = DemoTruth["fields"][number];

export function readTruth(json: string): DemoTruth {
  const raw: unknown = JSON.parse(json);
  return truthSchema.parse(raw);
}

const centre = ([x, y, w, h]: Box): { x: number; y: number } => ({
  x: x + w / 2,
  y: y + h / 2,
});

const holds = ([x, y, w, h]: Box, at: { x: number; y: number }): boolean =>
  at.x >= x && at.x <= x + w && at.y >= y && at.y <= y + h;

/**
 * The ids a careful reader would cite for a truth field. A one-line value cites
 * every segment of its page that holds the centre of the truth box. A value of
 * several lines cites, for each line, the first segment (in document order)
 * whose text includes the line and whose own centre lies in the truth box.
 */
function idsOf(field: TruthField, pages: readonly IndexedPage[]): string[] {
  const segments: readonly Segment[] =
    pages.find((p) => p.pageNo === field.page)?.segments ?? [];
  const lines = field.text.split("\n");
  if (lines.length === 1) {
    const at = centre(field.box);
    return segments.filter((s) => holds(s.box, at)).map((s) => s.id);
  }
  return lines.flatMap((line) => {
    const found = segments.find(
      (s) => s.text.includes(line) && holds(field.box, centre(s.box)),
    );
    return found === undefined ? [] : [found.id];
  });
}

/** The answer of a reader that never errs and is always sure: the truth's own text, every certainty clear. */
export function oracleAnswer(
  truth: DemoTruth,
  pages: readonly IndexedPage[],
): PoModelAnswer {
  const cell = (key: string, lineIndex: number | null): ModelCell =>
    truthCell(truth, pages, key, lineIndex);
  const lineCount = linesOf(truth);
  return {
    header: {
      customerName: cell("customerName", null),
      customerNumber: cell("customerNumber", null),
      poNumber: cell("poNumber", null),
      poDate: cell("poDate", null),
      requiredDate: cell("requiredDate", null),
      currency: cell("currency", null),
      incoterms: cell("incoterms", null),
      paymentTerms: cell("paymentTerms", null),
      billTo: cell("billTo", null),
      shipTo: cell("shipTo", null),
      buyerContact: cell("buyerContact", null),
    },
    lines: Array.from({ length: lineCount }, (_, n) => ({
      partNumber: cell("lines.partNumber", n),
      description: cell("lines.description", n),
      quantity: cell("lines.quantity", n),
      unitPrice: cell("lines.unitPrice", n),
      amount: cell("lines.amount", n),
    })),
    totals: {
      subtotal: cell("subtotal", null),
      tax: cell("tax", null),
      freight: cell("freight", null),
      total: cell("total", null),
    },
    warnings: [],
  };
}

/** One field of the truth as a sure reader would cite it, or null when the truth has none. */
export function truthCell(
  truth: DemoTruth,
  pages: readonly IndexedPage[],
  key: string,
  lineIndex: number | null,
): ModelCell {
  const field = truth.fields.find(
    (f) => f.key === key && f.lineIndex === lineIndex,
  );
  return field === undefined
    ? null
    : { text: field.text, at: idsOf(field, pages), certainty: "clear" };
}

const linesOf = (truth: DemoTruth): number =>
  truth.fields.reduce((most, f) => Math.max(most, (f.lineIndex ?? -1) + 1), 0);

/** The same perfect reader for a packing list: its own keys only, cartons and weights are not read. */
export function packingListOracleAnswer(
  truth: DemoTruth,
  pages: readonly IndexedPage[],
): PackingListModelAnswer {
  const cell = (key: string, lineIndex: number | null): ModelCell =>
    truthCell(truth, pages, key, lineIndex);
  return {
    header: {
      packingListNumber: cell("packingListNumber", null),
      packingListDate: cell("packingListDate", null),
      poNumber: cell("poNumber", null),
      customerName: cell("customerName", null),
      shipTo: cell("shipTo", null),
    },
    lines: Array.from({ length: linesOf(truth) }, (_, n) => ({
      partNumber: cell("lines.partNumber", n),
      description: cell("lines.description", n),
      quantity: cell("lines.quantity", n),
    })),
    totals: { totalQuantity: cell("totalQuantity", null) },
    warnings: [],
  };
}

const pricedLines = (
  cell: (key: string, lineIndex: number | null) => ModelCell,
  count: number,
) =>
  Array.from({ length: count }, (_, n) => ({
    partNumber: cell("lines.partNumber", n),
    description: cell("lines.description", n),
    quantity: cell("lines.quantity", n),
    unitPrice: cell("lines.unitPrice", n),
    amount: cell("lines.amount", n),
  }));

/** The same perfect reader for a proforma invoice: its own keys only, the bank box is not read. */
export function piOracleAnswer(
  truth: DemoTruth,
  pages: readonly IndexedPage[],
): PiModelAnswer {
  const cell = (key: string, lineIndex: number | null): ModelCell =>
    truthCell(truth, pages, key, lineIndex);
  return {
    header: {
      piNumber: cell("piNumber", null),
      piDate: cell("piDate", null),
      validUntil: cell("validUntil", null),
      poNumber: cell("poNumber", null),
      customerName: cell("customerName", null),
      billTo: cell("billTo", null),
      shipTo: cell("shipTo", null),
      incoterms: cell("incoterms", null),
      paymentTerms: cell("paymentTerms", null),
      currency: cell("currency", null),
    },
    lines: pricedLines(cell, linesOf(truth)),
    totals: {
      subtotal: cell("subtotal", null),
      tax: cell("tax", null),
      freight: cell("freight", null),
      total: cell("total", null),
      amountDue: cell("amountDue", null),
      balanceDue: cell("balanceDue", null),
    },
    warnings: [],
  };
}

/** The same perfect reader for an invoice. */
export function invoiceOracleAnswer(
  truth: DemoTruth,
  pages: readonly IndexedPage[],
): InvoiceModelAnswer {
  const cell = (key: string, lineIndex: number | null): ModelCell =>
    truthCell(truth, pages, key, lineIndex);
  return {
    header: {
      invoiceNumber: cell("invoiceNumber", null),
      invoiceDate: cell("invoiceDate", null),
      dueDate: cell("dueDate", null),
      poNumber: cell("poNumber", null),
      customerName: cell("customerName", null),
      billTo: cell("billTo", null),
      shipTo: cell("shipTo", null),
      incoterms: cell("incoterms", null),
      paymentTerms: cell("paymentTerms", null),
      currency: cell("currency", null),
    },
    lines: pricedLines(cell, linesOf(truth)),
    totals: {
      subtotal: cell("subtotal", null),
      tax: cell("tax", null),
      freight: cell("freight", null),
      total: cell("total", null),
    },
    warnings: [],
  };
}
