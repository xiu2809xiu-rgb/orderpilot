import { DOCUMENT_LIMITS, type DocumentView } from "@orderpilot/shared";
import type { DocumentRecord } from "./document-types.js";

/** A document as its owner sees it: a name, a size, a short fingerprint and a state. Never the key or the whole hash. */
export function toView(document: DocumentRecord): DocumentView {
  return {
    id: document.id,
    name: document.fileName,
    byteSize: document.byteSize,
    fingerprint: document.sha256.slice(0, DOCUMENT_LIMITS.fingerprintLength),
    status: document.status,
    attested: document.attested,
    createdAt: document.createdAt.toISOString(),
  };
}
