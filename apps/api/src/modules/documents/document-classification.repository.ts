import {
  DOCUMENT_TYPE_EVIDENCE,
  DOCUMENT_TYPE_REASONS,
  classifiedDocumentTypeSchema,
  DOCUMENT_FIELD_CERTAINTIES,
  type DocumentTypeReason,
} from "@orderpilot/shared";
import { z } from "zod";
import type { DocumentClassification as ClassificationRow } from "../../generated/prisma/client.js";
import type { StoredClassification } from "./document-types.js";

const certaintySchema = z.enum(DOCUMENT_FIELD_CERTAINTIES);
const evidenceSchema = z.enum(DOCUMENT_TYPE_EVIDENCE);
const boxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const reasonSchema = z.enum(DOCUMENT_TYPE_REASONS);

/** The longest a reason code is quoted in a log line: a code is a short fixed word, so a longer one is not trusted to be one. */
const LOGGED_CODE_MAX = 40;

/**
 * Reads the type row of a document back, leniently (A-1, ADR 0095). The row is
 * read by every route of a document, Delete, the restart, the claim and the
 * sweep included, so a word that a later change renames must never make them
 * throw. Each failure reads towards the safe side instead:
 *
 * - an unknown reason is dropped from the list and sets `unknownReasons`,
 *   which counts as the worst case, so a renamed `hidden_text` never lets a
 *   type through;
 * - an evidence word or a box that does not parse reads as `absent` and null,
 *   and the stored confidence is kept;
 * - a type, a decided type or a certainty that does not parse reads the whole
 *   row as no type row, and the document then behaves as one read before A-1.
 *
 * `note` receives fixed words only: never text of the document.
 */
export function classificationOf(
  row: ClassificationRow | null,
  note: (message: string) => void,
): StoredClassification | null {
  if (row === null) return null;
  const type = classifiedDocumentTypeSchema.safeParse(row.type);
  const certainty = certaintySchema.safeParse(row.certainty);
  const decided =
    row.decidedType === null
      ? { success: true as const, data: null }
      : classifiedDocumentTypeSchema.safeParse(row.decidedType);
  if (!type.success || !certainty.success || !decided.success) {
    note(
      "A stored document type did not parse, so the document reads as having none.",
    );
    return null;
  }
  const reasons: DocumentTypeReason[] = [];
  const unknown: string[] = [];
  for (const code of row.reasons) {
    const parsed = reasonSchema.safeParse(code);
    if (parsed.success) reasons.push(parsed.data);
    else unknown.push(code.slice(0, LOGGED_CODE_MAX));
  }
  if (unknown.length > 0) {
    note(`A stored document type has unknown reasons: ${unknown.join(", ")}.`);
  }
  const evidence = evidenceSchema.safeParse(row.evidence);
  const box = boxSchema.safeParse(row.box);
  return {
    runNo: row.runNo,
    mock: row.mock,
    model: row.model,
    promptVersion: row.promptVersion,
    type: type.data,
    certainty: certainty.data,
    confidence: row.confidence.toNumber(),
    reasons,
    unknownReasons: unknown.length > 0,
    evidence: evidence.success ? evidence.data : "absent",
    segmentIds: [...row.segmentIds],
    page: row.page,
    box: box.success ? box.data : null,
    createdAt: row.createdAt,
    decidedType: decided.data,
    decidedById: row.decidedById,
    decidedAt: row.decidedAt,
  };
}
