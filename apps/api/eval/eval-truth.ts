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
