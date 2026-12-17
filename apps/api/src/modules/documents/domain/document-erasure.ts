import type { DocumentStatus } from "@orderpilot/shared";

/**
 * What deleting an upload does with its row, by status (ADR 0090):
 *
 * - `erase`: the file, text and fields go. A job may still be running for
 *   UPLOADED, READING, READ, CLASSIFYING and EXTRACTING; it is not stopped, its
 *   result is discarded because the row no longer accepts it.
 * - `confirmed`: refused. A confirmed document feeds the checks (ADR 0087), so
 *   the person reopens it first and deletes it in a second, audited step.
 * - `already`: a second delete answers as the first did, so a retry is safe.
 */
export type ErasureVerdict = "erase" | "confirmed" | "already";

/** Every status is placed: a new status fails the type until someone decides it. */
const VERDICTS: Readonly<Record<DocumentStatus, ErasureVerdict>> = {
  UPLOADED: "erase",
  READING: "erase",
  READ: "erase",
  CLASSIFYING: "erase",
  EXTRACTING: "erase",
  NEEDS_REVIEW: "erase",
  CONFIRMED: "confirmed",
  FAILED: "erase",
  REFUSED: "erase",
  BLOCKED_BY_POLICY: "erase",
  UNSUPPORTED: "erase",
  DELETED: "already",
};

/** The statuses a delete may move away from: the repository's conditional update is built from them. */
export const ERASABLE_STATUSES = (
  Object.keys(VERDICTS) as DocumentStatus[]
).filter((status) => VERDICTS[status] === "erase");

export class DocumentErasure {
  judge(status: DocumentStatus): ErasureVerdict {
    return VERDICTS[status];
  }
}

/** False for a tombstone: every read and every move treats a deleted upload as an unknown id. */
export function isLive(document: { readonly status: DocumentStatus }): boolean {
  return document.status !== "DELETED";
}
