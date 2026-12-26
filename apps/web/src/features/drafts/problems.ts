import type { DraftMode, DraftStatus } from "@orderpilot/shared";
import { ApiError, traceIdOf } from "@/lib/api/errors";

/** What the card does with a draft. */
export type DraftAction = "send" | "save" | "discard";

export type ProblemKind =
  | "moved"
  | "sent"
  | "discarded"
  | "inbox"
  | "disabled"
  | "content"
  | "recipient"
  | "limited"
  | "forbidden"
  | "missing"
  | "unknown";

export interface Problem {
  action: DraftAction;
  kind: ProblemKind;
  traceId?: string | undefined;
  /** The draft ended, and it could not be read to show how. */
  unread?: boolean;
}

/**
 * Why an action on a draft failed, in the card's own terms. The two 409s share
 * a code and differ only in their words, so the draft is read to tell them
 * apart. Anything that does not say for sure that nothing happened (no answer,
 * a proxy's page, a server fault) is "unknown", so that a message is never
 * offered again blindly.
 */
export async function problemOf(
  action: DraftAction,
  error: unknown,
  readStatus: () => Promise<DraftStatus>,
): Promise<Problem> {
  const traceId = traceIdOf(error);
  const as = (kind: ProblemKind): Problem => ({ action, kind, traceId });
  if (!(error instanceof ApiError) || !error.fromEnvelope) return as("unknown");
  switch (error.code) {
    case "CONFLICT": {
      const status = await readStatus().catch(() => null);
      if (status === "SENT") return as("sent");
      return as(status === "DISCARDED" ? "discarded" : "moved");
    }
    case "FORBIDDEN":
      return as("forbidden");
    case "NOT_FOUND":
      return as("missing");
    case "MAIL_DISABLED":
      return as("disabled");
    case "UPSTREAM_UNAVAILABLE":
      return as(action === "send" ? "inbox" : "unknown");
    case "DRAFT_CONTENT_REFUSED":
      return as("content");
    case "RATE_LIMITED":
      return as("limited");
    case "VALIDATION_FAILED":
      return as(
        error.details.some((issue) => issue.path === "recipient")
          ? "recipient"
          : "unknown",
      );
    default:
      return as("unknown");
  }
}

/** The draft on screen cannot be trusted until it is read again. */
export function needsReload(kind: ProblemKind): boolean {
  return kind === "moved" || kind === "missing" || kind === "unknown";
}

/** Nothing is offered on the card until the message is read again. */
export function needsRead(problem: Problem): boolean {
  return problem.unread === true || needsReload(problem.kind);
}

/** The draft ended under the person's hands: it is read again at once. */
export function hasEnded(kind: ProblemKind): boolean {
  return kind === "sent" || kind === "discarded";
}

export type CreateProblemKind =
  | "cap"
  | "refused"
  | "forbidden"
  | "gone"
  | "content"
  | "limited"
  | "busy"
  | "provider"
  | "unknown"
  | "other";

export interface CreateProblem {
  kind: CreateProblemKind;
  traceId: string | undefined;
  /** Trying again can help. */
  retry: boolean;
  /** The AI failed, so the person can still write it. */
  write: boolean;
}

const NO_RETRY: ReadonlySet<CreateProblemKind> = new Set([
  "cap",
  "refused",
  "forbidden",
  "gone",
]);

function createKind(mode: DraftMode, error: unknown): CreateProblemKind {
  if (!(error instanceof ApiError) || !error.fromEnvelope) return "unknown";
  switch (error.code) {
    case "CONFLICT":
      return "cap";
    case "FORBIDDEN":
      return mode === "ai" ? "refused" : "forbidden";
    case "NOT_FOUND":
      return "gone";
    case "DRAFT_CONTENT_REFUSED":
      return "content";
    case "RATE_LIMITED":
      return mode === "ai" ? "limited" : "busy";
    case "UPSTREAM_UNAVAILABLE":
      return mode === "ai" ? "provider" : "other";
    default:
      return "other";
  }
}

export function createProblemOf(
  mode: DraftMode,
  error: unknown,
): CreateProblem {
  const kind = createKind(mode, error);
  return {
    kind,
    traceId: traceIdOf(error),
    retry: !NO_RETRY.has(kind),
    write: mode === "ai" && kind !== "cap" && kind !== "gone",
  };
}
