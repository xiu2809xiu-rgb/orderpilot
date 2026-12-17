import type { SparkMessage } from "@orderpilot/shared";
import { ApiError, traceIdOf } from "@/lib/api/errors";

/**
 * Where a turn stands. A turn is a question and what came of it:
 * - thinking: the question is with the server;
 * - answered: Spark's text, with what it looked at;
 * - failed: the server stored a failed answer, with a reason code;
 * - problem: the call itself did not work (see `ProblemKind`);
 * - stopped: the person stopped it;
 * - unanswered: a reopened question that has no stored answer yet.
 */
export type TurnPhase =
  "thinking" | "answered" | "failed" | "problem" | "stopped" | "unanswered";

/** What went wrong with the call, in the words a person is told. */
export type ProblemKind = "error" | "denied" | "limited" | "busy";

export interface Problem {
  kind: ProblemKind;
  /** For a person to quote, when the call got as far as the API or failed in the client. */
  traceId: string | null;
  /** From the Retry-After header of a 429; null for the daily limit, which has none. */
  retryAfterSeconds: number | null;
}

export interface Turn {
  /** Local, only to key the list: a reopened conversation has no ids in common with a new one. */
  id: number;
  question: string;
  phase: TurnPhase;
  answer: SparkMessage | null;
  problem: Problem | null;
  /** True for an answer that arrived in this panel, whose words are written in. */
  fresh: boolean;
  /** When the question was sent (performance.now), for the seconds it has waited. */
  startedAt: number;
  /** How long the answer took, once it is over. */
  seconds: number | null;
}

/** What a failed call means for the person, from the status the API gave. */
export function problemOf(error: unknown): Problem {
  const traceId = traceIdOf(error) ?? null;
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return { kind: "denied", traceId, retryAfterSeconds: null };
    }
    if (error.status === 429) {
      return {
        kind: "limited",
        traceId,
        retryAfterSeconds: error.retryAfterSeconds,
      };
    }
    // The question before is still being answered, which a stopped one may be.
    if (error.status === 409) {
      return { kind: "busy", traceId, retryAfterSeconds: null };
    }
  }
  return { kind: "error", traceId, retryAfterSeconds: null };
}

/**
 * A stored conversation as turns: each question with the answer that follows
 * it. A question with no answer after it is one the server has not answered
 * (yet), and a reopened turn is never written in word by word.
 */
export function turnsOf(
  messages: readonly SparkMessage[],
  firstId: number,
): Turn[] {
  const turns: Turn[] = [];
  for (const [index, message] of messages.entries()) {
    if (message.role !== "USER") continue;
    const next = messages[index + 1];
    const answer = next?.role === "ASSISTANT" ? next : null;
    turns.push({
      id: firstId + turns.length,
      question: message.text,
      phase:
        answer === null
          ? "unanswered"
          : answer.status === "FAILED"
            ? "failed"
            : answer.status === "STOPPED"
              ? "stopped"
              : "answered",
      answer,
      problem: null,
      fresh: false,
      startedAt: 0,
      seconds: null,
    });
  }
  return turns;
}
