import {
  DOCUMENT_LIMITS,
  documentStateOf,
  type DocumentListRow,
  type DocumentView,
} from "@orderpilot/shared";
import type { DocumentListRecord, DocumentRecord } from "./document-types.js";
import { kindOfObjectKey } from "./domain/allowed-types.js";
import { canRetry, stepsOf } from "./domain/document-lifecycle.js";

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
    steps: stepsOf(document),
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
