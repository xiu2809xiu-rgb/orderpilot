import {
  DOCUMENT_RETRIES_MAX,
  type DocumentStatus,
  type DocumentStep,
} from "@orderpilot/shared";

/** The queue and the job that read a stored document (ADR 0076). */
export const DOCUMENTS_QUEUE = "documents";
export const READ_DOCUMENT_JOB = "read-document";

/** A row still UPLOADED after this long lost its job, and gets a new one. */
export const UPLOADED_GRACE_MS = 2 * 60_000;

/** A row still READING after this long was lost with its process, and is failed. */
export const READING_LIMIT_MS = 5 * 60_000;

/**
 * Where a status may come from. The one table of the moves this step makes:
 * the repository's conditional updates are built from it, so a job of an old
 * run, or a second delivery of one, finds the row has moved and does nothing.
 *
 * UPLOADED goes to UNSUPPORTED directly for a file nobody stated to be
 * synthetic, so that it is never opened and never shows as being read.
 */
const SOURCES: Partial<Record<DocumentStatus, readonly DocumentStatus[]>> = {
  READING: ["UPLOADED", "READING"],
  READ: ["READING"],
  UNSUPPORTED: ["UPLOADED", "READING"],
  REFUSED: ["READING"],
  FAILED: ["READING"],
  UPLOADED: ["FAILED"],
};

/** The statuses a document may move to `to` from. Empty for a status this step never moves to. */
export function sourcesOf(to: DocumentStatus): readonly DocumentStatus[] {
  return SOURCES[to] ?? [];
}

export function canMove(from: DocumentStatus, to: DocumentStatus): boolean {
  return sourcesOf(to).includes(from);
}

/**
 * The id of the job of one run. BullMQ ignores an add whose id still exists
 * among its kept finished or failed jobs, so the run number is part of it: a
 * retry is a new id. No colon: BullMQ reserves it.
 */
export function jobIdOf(documentId: string, runNo: number): string {
  return `${documentId}-r${String(runNo)}`;
}

/** What the lifecycle needs of a row. */
export interface LifecycleFacts {
  readonly status: DocumentStatus;
  readonly retryCount: number;
  readonly createdAt: Date;
  readonly readStartedAt: Date | null;
  readonly readFinishedAt: Date | null;
}

/** A failed document may be read again until the person has used their retries. */
export function canRetry(facts: LifecycleFacts): boolean {
  return facts.status === "FAILED" && facts.retryCount < DOCUMENT_RETRIES_MAX;
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

/**
 * The steps a document went through, as the page shows them. "Stored" is done
 * as soon as the row exists. "Read" waits, runs, is done, or stopped without a
 * result (not read, refused or failed). Later steps add their own entries.
 */
export function stepsOf(facts: LifecycleFacts): DocumentStep[] {
  const stored: DocumentStep = {
    key: "stored",
    state: "done",
    startedAt: iso(facts.createdAt),
    finishedAt: iso(facts.createdAt),
  };
  const times = {
    startedAt: iso(facts.readStartedAt),
    finishedAt: iso(facts.readFinishedAt),
  };
  switch (facts.status) {
    case "UPLOADED":
      return [stored, { key: "read", state: "waiting", ...times }];
    case "READING":
      return [stored, { key: "read", state: "active", ...times }];
    case "UNSUPPORTED":
    case "REFUSED":
    case "FAILED":
    case "BLOCKED_BY_POLICY":
      return [stored, { key: "read", state: "stopped", ...times }];
    default:
      return [stored, { key: "read", state: "done", ...times }];
  }
}
