import type { DocumentCounts, DocumentStatus } from "@orderpilot/shared";

/** The facts of a row the gate looks at. */
export interface FileGateFacts {
  readonly status: DocumentStatus;
  readonly counts: DocumentCounts | null;
  readonly objectDeletedAt: Date | null;
}

/**
 * The statuses whose stored file is served for drawing: the pages are stored
 * (`counts` is set) and the document is in a status that keeps it drawable.
 * So a person whose fields could not be read (UNSUPPORTED for a document that
 * is too long, or FAILED) still sees their page.
 *
 * REFUSED and BLOCKED_BY_POLICY are left out on purpose. A refused file is
 * deleted. A blocked document keeps its stored copy, so that it can be read
 * again when the data rule changes, and it is not served: the rule said this
 * data may not go to a provider, and showing it back is a decision for the
 * step that decides how a blocked document is handled.
 */
const SERVED: ReadonlySet<DocumentStatus> = new Set([
  "READ",
  "CLASSIFYING",
  "EXTRACTING",
  "NEEDS_REVIEW",
  "CONFIRMED",
  "UNSUPPORTED",
  "FAILED",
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
