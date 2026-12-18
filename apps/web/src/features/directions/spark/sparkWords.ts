import {
  SPARK_ERROR_CODES,
  type SparkErrorCode,
  type SparkProvider,
  type SparkSource,
  type SparkStep,
} from "@orderpilot/shared";
import { parseSparkText, plainTextOf } from "./sparkMarkdown";
import type { Problem, Turn } from "./sparkTurns";

export type Translate = (
  key: string,
  options?: Record<string, unknown>,
) => string;

// A Map and not an object: a tool name is the server's record of what the
// model asked for, so it may be any text, and an object would answer for
// names like "constructor".
const TOOL_WORDS = new Map<string, string>([
  ["check_stock", "checkStock"],
  ["find_orders", "findOrders"],
  ["get_order", "getOrder"],
  ["find_documents", "findDocuments"],
  ["get_document", "getDocument"],
]);

/** What a tool step says, in the person's words: what ran, or that it was refused or failed. */
export function stepWords(t: Translate, step: SparkStep): string {
  return t(
    `thought.tool.${TOOL_WORDS.get(step.tool) ?? "other"}.${step.status}`,
  );
}

/**
 * Where a source opens in the app, or null for a kind that has no page. The
 * link is made here from the server's own record, never from the model's text.
 * That holds for a record number written in the answer's prose as well: the
 * text only chooses where an id is shown (sparkInlineLinks.ts), and the target
 * is this function's.
 *
 * A document opens the review page at the page Spark read, and only when the
 * person's session can open that page (`documentsOpen`: it is a demo part, and
 * the role may upload). Anyone else gets a plain chip, never a link that lands
 * on a refusal or a missing page.
 */
export function sourceLink(
  source: SparkSource,
  documentsOpen = false,
): string | null {
  switch (source.kind) {
    case "document":
      return documentsOpen
        ? `/upload?document=${encodeURIComponent(source.id)}${source.page === undefined ? "" : `&page=${String(source.page)}`}`
        : null;
    case "order":
      return `/orders/${encodeURIComponent(source.id)}`;
    case "item":
      return `/master-data/items/${encodeURIComponent(source.id)}`;
    default:
      return null;
  }
}

/** The words that say who answered: "Mock AI" for the mock, else the model's name. */
export function providerWords(
  t: Translate,
  provider: SparkProvider | null,
): string | null {
  if (provider === null) return null;
  return provider.mock ? t("answer.mock") : provider.model;
}

const isErrorCode = (code: string): code is SparkErrorCode =>
  SPARK_ERROR_CODES.some((known) => known === code);

/** Why a stored answer failed. A code this app does not know reads as the general one. */
export function failureWords(t: Translate, code: string | null): string {
  return t(`failed.${code !== null && isErrorCode(code) ? code : "internal"}`);
}

/** What a failed call says; a 429 says when to try again if the API did. */
export function problemWords(t: Translate, problem: Problem): string {
  if (problem.kind === "limited") {
    return problem.retryAfterSeconds === null
      ? t("problem.limitedLater")
      : t("problem.limited", { count: problem.retryAfterSeconds });
  }
  return t(`problem.${problem.kind}`);
}

/**
 * The one thing said aloud when a turn's result arrives: Spark's text, or the
 * line that says why there is none.
 */
export function announcementOf(t: Translate, turn: Turn): string {
  if (turn.phase === "answered" && turn.answer !== null) {
    return `${t("thread.spark")}: ${plainTextOf(parseSparkText(turn.answer.text))}`;
  }
  if (turn.phase === "failed" && turn.answer !== null) {
    return failureWords(t, turn.answer.errorCode);
  }
  if (turn.phase === "problem" && turn.problem !== null) {
    return problemWords(t, turn.problem);
  }
  return "";
}
