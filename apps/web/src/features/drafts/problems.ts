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
  | "unfinished"
  | "limited"
  | "forbidden"
  | "missing"
  | "unknown";

export interface Problem {
  action: DraftAction;
  kind: ProblemKind;
  traceId?: string | undefined;
  /** The draft ended, and the card does not show it as it is now yet. */
  unread?: boolean;
}

const names = (error: ApiError, path: string): boolean =>
  error.details.some((issue) => issue.path === path);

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
      if (names(error, "recipient")) return as("recipient");
      return as(names(error, "body") ? "unfinished" : "unknown");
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

/** The draft ended under the person's hands. */
export function hasEnded(kind: ProblemKind): boolean {
  return kind === "sent" || kind === "discarded";
}

export type CreateProblemKind =
  | "cap"
  | "open"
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

/** Another message of this kind cannot be started, whoever writes it. */
const NO_ROOM: ReadonlySet<CreateProblemKind> = new Set([
  "cap",
  "open",
  "gone",
]);
const NO_RETRY: ReadonlySet<CreateProblemKind> = new Set([
  ...NO_ROOM,
  "refused",
  "forbidden",
]);

function createKind(mode: DraftMode, error: unknown): CreateProblemKind {
  if (!(error instanceof ApiError) || !error.fromEnvelope) return "unknown";
  switch (error.code) {
    case "CONFLICT":
      return names(error, "kind") ? "open" : "cap";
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
    write: mode === "ai" && !NO_ROOM.has(kind),
  };
}
