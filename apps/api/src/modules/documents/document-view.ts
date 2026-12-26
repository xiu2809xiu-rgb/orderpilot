import {
  DOCUMENT_LIMITS,
  documentStateOf,
  isUncertain,
  type DocumentClassification,
  type DocumentListRow,
  type DocumentView,
} from "@orderpilot/shared";
import type {
  DocumentListRecord,
  DocumentRecord,
  StoredClassification,
} from "./document-types.js";
import { kindOfObjectKey } from "./domain/allowed-types.js";
import { canRetry, stepsOf } from "./domain/document-lifecycle.js";
import { mustBeChosen } from "./domain/extraction/type-routing.js";

/**
 * What a document's type looks like to a page: the reader's answer with where
 * its words are printed, and the person's decision beside it. Never the words.
 * One builder, so the view and the fields answer cannot differ. Null for a
 * document with no type row.
 */
export function classificationViewOf(
  stored: StoredClassification | null,
): DocumentClassification | null {
  if (stored === null) return null;
  const decided =
    stored.decidedType !== null &&
    stored.decidedById !== null &&
    stored.decidedAt !== null;
  return {
    type: stored.type,
    confidence: stored.confidence,
    // Worked out from the stored confidence, so a lenient read of the row cannot disagree with it.
    uncertain: isUncertain(stored.confidence),
    reasons: [...stored.reasons],
    mustBeChosen: mustBeChosen(stored),
    page: stored.page,
    box: stored.box === null ? null : [...stored.box],
    segmentIds: [...stored.segmentIds],
    reader: {
      mock: stored.mock,
      model: stored.model,
      promptVersion: stored.promptVersion,
      readAt: stored.createdAt.toISOString(),
    },
    decision: decided
      ? {
          type: stored.decidedType,
          decidedAt: stored.decidedAt.toISOString(),
          decidedById: stored.decidedById,
        }
      : null,
  };
}

/**
 * A document as its owner sees it: a name, a size, a short fingerprint, a
 * state, the steps it went through with their times, what reading found and
 * why it stopped. Never the key, the whole hash or any text.
 */
export function toView(document: DocumentRecord): DocumentView {
  return {
    id: document.id,
    name: document.fileName,
    byteSize: document.byteSize,
    fingerprint: document.sha256.slice(0, DOCUMENT_LIMITS.fingerprintLength),
    status: document.status,
    attested: document.attested,
    createdAt: document.createdAt.toISOString(),
    reasonCode: document.reasonCode,
    traceId: document.traceId,
    objectDeleted: document.objectDeletedAt !== null,
    steps: stepsOf({
      ...document,
      extracted: document.readAs !== null,
      classifiedAt: document.classification?.createdAt ?? null,
    }),
    counts: document.counts,
    canRetry: canRetry(document),
    // Set from the moment the read finds pictures, so the page can say what it waits for.
    vision:
      document.visionPages === null
        ? null
        : {
            pagesRead: Math.min(document.visionPagesRead, document.visionPages),
            pagesTotal: document.visionPages,
          },
    documentVersion: document.version,
    classification: classificationViewOf(document.classification),
    fieldsRead: document.readAs !== null,
    fieldsReadAs: document.readAs,
    orderNo: document.orderNo,
  };
}

/**
 * A row of the Documents page. The kind comes from the key the server made at
 * upload, never from the person's file name. A deleted upload has no state, so
 * one that reaches here is a broken query: fail loudly instead of drawing it.
 */
export function toListRow(document: DocumentListRecord): DocumentListRow {
  const state = documentStateOf(document.status);
  if (state === null) throw new Error("A deleted upload reached the list");
  return {
    id: document.id,
    name: document.fileName,
    kind: kindOfObjectKey(document.objectKey) ?? null,
    byteSize: document.byteSize,
    state,
    createdAt: document.createdAt.toISOString(),
  };
}
