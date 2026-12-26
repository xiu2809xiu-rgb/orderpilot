import {
  classifiedDocumentTypeSchema,
  type ClassifiedDocumentType,
} from "@orderpilot/shared";
import { z } from "zod";
import type { TruthEntry } from "./accuracy-scorer.js";

// The part of a ground-truth file the harness reads: each field's id and
// value, and the layout. The demo files and the hold-out files carry much
// more (boxes, pages, confidences), which the schema leaves out. A file that
// holds no field is refused: a truth with nothing in it would score 100%.

const truthFileSchema = z.object({
  layout: z.string().min(1),
  fields: z
    .array(z.object({ id: z.string().min(1), value: z.string() }))
    .min(1),
});

export interface EvalTruth {
  readonly layout: string;
  readonly fields: readonly TruthEntry[];
}

export function readEvalTruth(json: string): EvalTruth {
  const raw: unknown = JSON.parse(json);
  return truthFileSchema.parse(raw);
}

// What the document-type figure reads of a truth file: the type, and the layout
// when the file has one. The fields of a PI or an invoice are not read here, and
// a file with no type, or a type outside the seven, is refused.
const typeTruthSchema = z.object({
  documentType: classifiedDocumentTypeSchema,
  layout: z.string().min(1).optional(),
});

export interface TypeTruth {
  readonly documentType: ClassifiedDocumentType;
  readonly layout: string | undefined;
}

export function readTypeTruth(json: string): TypeTruth {
  const raw: unknown = JSON.parse(json);
  const parsed = typeTruthSchema.parse(raw);
  return { documentType: parsed.documentType, layout: parsed.layout };
}
