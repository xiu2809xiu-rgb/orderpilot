import type { DocumentCounts, DocumentStatus } from "@orderpilot/shared";

/** The facts of a row the gate looks at. */
export interface FileGateFacts {
  readonly status: DocumentStatus;
  readonly counts: DocumentCounts | null;
  readonly objectDeletedAt: Date | null;
}

/**
 * The statuses whose stored file is served for drawing: the document was read,
 * and any step after reading keeps it drawable. BLOCKED_BY_POLICY is left out
 * on purpose: the step that makes that status must first decide whether a
 * blocked document's stored copy is kept, and until then nothing is served.
 */
const SERVED: ReadonlySet<DocumentStatus> = new Set([
  "READ",
  "CLASSIFYING",
  "EXTRACTING",
  "NEEDS_REVIEW",
  "CONFIRMED",
]);

/**
 * Whether a stored file may be sent back. A pure class: a new status is
 * refused until it is placed here.
 */
export class DocumentFileGate {
  canServe(facts: FileGateFacts): boolean {
    return (
      facts.counts !== null &&
      facts.objectDeletedAt === null &&
      SERVED.has(facts.status)
    );
  }
}
