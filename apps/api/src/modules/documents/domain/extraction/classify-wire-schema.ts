import {
  CLASSIFIED_DOCUMENT_TYPES,
  DOCUMENT_FIELD_CERTAINTIES,
  type ClassifiedDocumentType,
  type DocumentFieldCertainty,
} from "@orderpilot/shared";
import { z } from "zod";

// What the model is asked to return for the type of a document (A-1, ADR
// 0095). Like the PO's wire schema it holds no union, no nullable and no
// optional key, so that Claude's structured outputs accept it (issue #584):
// a title that is not printed is sent with found false and turned back into
// null by typeAnswerFromWire. Each object is written out, key by key.

export const classifyWireAnswerSchema = z.object({
  type: z.enum(CLASSIFIED_DOCUMENT_TYPES),
  title: z.object({
    found: z.boolean(),
    text: z.string(),
    at: z.array(z.string()),
  }),
  certainty: z.enum(DOCUMENT_FIELD_CERTAINTIES),
});
export type ClassifyWireAnswer = z.infer<typeof classifyWireAnswerSchema>;

/** The answer the pipeline reads: a title that was not found is null. */
export interface TypeAnswer {
  readonly type: ClassifiedDocumentType;
  readonly title: {
    readonly text: string;
    readonly at: readonly string[];
  } | null;
  readonly certainty: DocumentFieldCertainty;
}

export function typeAnswerFromWire(wire: ClassifyWireAnswer): TypeAnswer {
  return {
    type: wire.type,
    title: wire.title.found
      ? { text: wire.title.text, at: [...wire.title.at] }
      : null,
    certainty: wire.certainty,
  };
}
