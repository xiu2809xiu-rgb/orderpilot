import {
  DOCUMENT_RETRIES_MAX,
  type DocumentCounts,
  type DocumentStatus,
  type DocumentStep,
} from "@orderpilot/shared";

/** The queue and the job that read a stored document (ADR 0076). */
export const DOCUMENTS_QUEUE = "documents";
export const READ_DOCUMENT_JOB = "read-document";

/** The second queue and its job: the fields of a document whose text is read (ADR 0079). */
export const DOCUMENT_FIELDS_QUEUE = "document-fields";
export const READ_FIELDS_JOB = "read-fields";

/** The third queue and its job: the pictures of a document, read by a vision model (ADR 0085). */
export const DOCUMENT_VISION_QUEUE = "document-vision";
export const READ_PAGES_JOB = "read-pages";

/** A row still UPLOADED after this long lost its job, and gets a new one. */
export const UPLOADED_GRACE_MS = 2 * 60_000;

/** A row still READING after this long was lost with its process, and is failed. */
export const READING_LIMIT_MS = 5 * 60_000;

/** A row EXTRACTING that no job has claimed after this long lost its job, and gets a new one. */
export const EXTRACTING_GRACE_MS = 2 * 60_000;

const FIELDS_LIMIT_FLOOR_MS = 10 * 60_000;
const FIELDS_LIMIT_SLACK_MS = 2 * 60_000;
const BETWEEN_ATTEMPTS_MS = 30_000;

/** The most model calls one claimed fields run makes: the type, then the fields of the type to read as. */
export const FIELDS_CALLS_PER_RUN = 2;

/**
 * How long a claimed fields run may last before the sweep calls it timed out.
 * The gateway tries a provider request up to `maxAttempts` times and, apart
 * from that, asks again for an invalid answer up to `maxAttempts` rounds, so
 * the worst honest call is the rounds times (the tries times the timeout, plus
 * 30 seconds between them). Two minutes of slack for the rest of the run, and
 * never under ten minutes. Computed from the settings, so that a longer
 * `AI_TIMEOUT_MS` lengthens it and a slow model is never failed under its own
 * limit. A run makes at most two calls under its one claim, the type and then
 * the fields (A-1, ADR 0095), so the worst honest run is two such calls.
 */
export function fieldsRunLimitMs(
  settings: {
    readonly timeoutMs: number;
    readonly maxAttempts: number;
  },
  callsPerRun = FIELDS_CALLS_PER_RUN,
): number {
  const { timeoutMs, maxAttempts } = settings;
  const oneRound = maxAttempts * timeoutMs + BETWEEN_ATTEMPTS_MS;
  return Math.max(
    FIELDS_LIMIT_FLOOR_MS,
    callsPerRun * maxAttempts * oneRound + FIELDS_LIMIT_SLACK_MS,
  );
}

/**
 * Where a status may come from. The one table of the moves of reading a
 * document: the repository's conditional updates are built from it, so a job
 * of an old run, or a second delivery of one, finds the row has moved and does
 * nothing.
 *
 * UPLOADED goes to UNSUPPORTED directly for a file nobody stated to be
 * synthetic, so that it is never opened and never shows as being read.
 *
 * READ is passed over: the end of a reading goes from READING to EXTRACTING.
 * READ is outside the partial unique index and EXTRACTING is inside it, so a
 * document resting on READ could be sent again and the move would break the
 * index. READ stays in the enum for documents read before the fields step.
 *
 * NEEDS_REVIEW and CONFIRMED move between each other by a person's decision
 * (ADR 0084). A reopened document is inside the unique index again, so the
 * move can be refused by it when the same file was sent again meanwhile.
 *
 * NEEDS_REVIEW goes to EXTRACTING too: a person's decision that a document
 * is a type that is read now starts that type's reader for one whose fields
 * were never read (A-1, ADR 0095; A-2, ADR 0096). EXTRACTING and NEEDS_REVIEW are both inside the partial
 * unique index, so that move cannot clash with it.
 *
 * FAILED goes back to UPLOADED when its pages are not stored (read it again)
 * and to EXTRACTING when they are (read its fields again).
 */
const SOURCES: Partial<Record<DocumentStatus, readonly DocumentStatus[]>> = {
  READING: ["UPLOADED", "READING"],
  EXTRACTING: ["READING", "FAILED", "NEEDS_REVIEW"],
  // A person confirms a document that needs review, and may reopen it until an order is made from it.
  NEEDS_REVIEW: ["EXTRACTING", "CONFIRMED"],
  CONFIRMED: ["NEEDS_REVIEW"],
  UNSUPPORTED: ["UPLOADED", "READING", "EXTRACTING"],
  // From READING too: the vision job sends a picture, and the data rule can refuse it (ADR 0085).
  BLOCKED_BY_POLICY: ["READING", "EXTRACTING"],
  REFUSED: ["READING"],
  FAILED: ["READING", "EXTRACTING"],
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

/** The id of the vision job of one run: a letter of its own, so that no two jobs share an id. */
export function visionJobIdOf(documentId: string, runNo: number): string {
  return `${documentId}-v${String(runNo)}`;
}

/** A vision run that no job claimed after this long lost its job, and gets a new one. */
export const VISION_GRACE_MS = 2 * 60_000;

/**
 * How long a claimed vision run may last before the sweep calls it timed out:
 * for each page, the rounds of asking again for an invalid answer, twice (the
 * service asks once more when the assembler refuses the answer), each round
 * the tries times the timeout plus the wait between them; two minutes of slack
 * for the rest of the run. Worked out from the settings like `fieldsRunLimitMs`,
 * so that a longer `AI_TIMEOUT_MS` lengthens it. The run also keeps its own
 * budget (DOCUMENT_VISION_BUDGET_SECONDS), which normally ends it long before.
 */
export function visionRunLimitMs(
  settings: { readonly timeoutMs: number; readonly maxAttempts: number },
  pages: number,
): number {
  const { timeoutMs, maxAttempts } = settings;
  const oneRound = maxAttempts * timeoutMs + BETWEEN_ATTEMPTS_MS;
  return pages * 2 * maxAttempts * oneRound + FIELDS_LIMIT_SLACK_MS;
}

/**
 * The id of the fields job of one run: the same three values as the read job,
 * and a letter of its own so that the two never share an id.
 */
export function fieldsJobIdOf(documentId: string, runNo: number): string {
  return `${documentId}-f${String(runNo)}`;
}

/** What the lifecycle needs of a row. */
export interface LifecycleFacts {
  readonly status: DocumentStatus;
  readonly retryCount: number;
  readonly createdAt: Date;
  readonly readStartedAt: Date | null;
  readonly readFinishedAt: Date | null;
  readonly fieldsStartedAt: Date | null;
  readonly fieldsFinishedAt: Date | null;
  /** Set once the pages are stored. Whether they are is `counts !== null`, and nothing after the reading clears it. */
  readonly counts: DocumentCounts | null;
  /** When the type was stored, or null while none is (A-1, ADR 0095). */
  readonly classifiedAt: Date | null;
  /** Whether the fields of a document are stored. */
  readonly extracted: boolean;
}

/** A failed document may be read again until the person has used their retries. */
export function canRetry(
  facts: Pick<LifecycleFacts, "status" | "retryCount">,
): boolean {
  return facts.status === "FAILED" && facts.retryCount < DOCUMENT_RETRIES_MAX;
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

/**
 * The steps a document went through, as the page shows them. "Stored" is done
 * as soon as the row exists. "Read" waits, runs, is done, or stopped without a
 * result (not read, refused or failed). "Type" and "fields" follow the same
 * words, in that order: the fields job reads the type first, and a customer
 * PO's fields next (A-1, ADR 0095).
 *
 * "Fields" is not listed for a document that rests with a type and no fields
 * (any other type, or a PO draft that waits for a person), and neither is
 * "type" for one that was read before the type step, nor either for a document
 * that was read before the fields step (READ) or refused. A document that
 * stopped with its pages stored stopped at the type, or at the fields once its
 * type is stored; one that stopped without pages stopped at the read.
 */
export function stepsOf(facts: LifecycleFacts): DocumentStep[] {
  const stored: DocumentStep = {
    key: "stored",
    state: "done",
    startedAt: iso(facts.createdAt),
    finishedAt: iso(facts.createdAt),
  };
  const read = (state: DocumentStep["state"]): DocumentStep => ({
    key: "read",
    state,
    startedAt: iso(facts.readStartedAt),
    finishedAt: iso(facts.readFinishedAt),
  });
  // Where the type call began inside the run is not stored, and none is made up.
  const type = (state: DocumentStep["state"]): DocumentStep => ({
    key: "type",
    state,
    startedAt: null,
    finishedAt: iso(facts.classifiedAt),
  });
  const fields = (state: DocumentStep["state"]): DocumentStep => ({
    key: "fields",
    state,
    startedAt: iso(facts.fieldsStartedAt),
    finishedAt: iso(facts.fieldsFinishedAt),
  });
  const typed = facts.classifiedAt !== null;
  switch (facts.status) {
    case "UPLOADED":
      return [stored, read("waiting"), type("waiting"), fields("waiting")];
    case "READING":
      return [stored, read("active"), type("waiting"), fields("waiting")];
    case "EXTRACTING":
      return typed
        ? [stored, read("done"), type("done"), fields("active")]
        : [stored, read("done"), type("active"), fields("waiting")];
    case "NEEDS_REVIEW":
    case "CONFIRMED":
      if (!typed) return [stored, read("done"), fields("done")];
      return facts.extracted
        ? [stored, read("done"), type("done"), fields("done")]
        : [stored, read("done"), type("done")];
    case "REFUSED":
      return [stored, read("stopped")];
    case "UNSUPPORTED":
    case "FAILED":
    case "BLOCKED_BY_POLICY":
      if (facts.counts === null) {
        return [stored, read("stopped"), type("waiting"), fields("waiting")];
      }
      return typed
        ? [stored, read("done"), type("done"), fields("stopped")]
        : [stored, read("done"), type("stopped"), fields("waiting")];
    default:
      // READ, and CLASSIFYING which nothing writes: read before the fields step.
      return [stored, read("done")];
  }
}
