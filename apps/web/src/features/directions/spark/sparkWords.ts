import {
  SPARK_ERROR_CODES,
  type SparkErrorCode,
  type SparkProvider,
  type SparkSource,
  type SparkStep,
} from "@orderpilot/shared";
import { helpAddress } from "@/app/pages/settings/settingsAddress";
import { foundPapersOf } from "./foundPapers";
import { parseSparkText, plainTextOf } from "./sparkMarkdown";
import { documentAddress, itemAddress, orderAddress } from "./sparkPlaces";
import type { OpenOffer } from "./useOpenOffers";
import type { Problem, Turn } from "./sparkTurns";
import type { Translate } from "@/lib/translate";

export type { Translate };

// A Map and not an object: a tool name is the server's record of what the
// model asked for, so it may be any text, and an object would answer for
// names like "constructor".
const TOOL_WORDS = new Map<string, string>([
  ["check_stock", "checkStock"],
  ["find_orders", "findOrders"],
  ["get_order", "getOrder"],
  ["find_documents", "findDocuments"],
  ["get_document", "getDocument"],
  ["offer_to_open", "offerToOpen"],
  ["search_help", "searchHelp"],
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
      return documentsOpen ? documentAddress(source.id, source.page) : null;
    case "order":
      return orderAddress(source.id);
    case "item":
      return itemAddress(source.id);
    case "help":
      return helpAddress(source.id);
    default:
      return null;
  }
}

/** Where a source's link goes, for a screen reader: the link itself is named by the source. */
export function openSourceWords(t: Translate, source: SparkSource): string {
  const { kind, id } = source;
  if (kind === "help") return t("answer.openHelp");
  if (kind === "order") return t("answer.openOrder", { no: id });
  if (kind === "item") return t("answer.openItem", { no: id });
  return t("answer.openDocument");
}

/**
 * The one line under an answer that shows no source, from what the tools did
 * and never from the text. Offering a place puts no record into the answer and
 * searches nothing, so it does not count as a search.
 */
export function noSourceWords(
  t: Translate,
  steps: readonly SparkStep[],
): string {
  const searched = steps.some(
    (step) => step.status === "ran" && step.tool !== "offer_to_open",
  );
  return t(searched ? "answer.searchedNothing" : "answer.lookedAtNothing");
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
 * What is said about the papers under an answer: how many are listed, and how
 * many of them only come close. A paper of two lists is one paper, and one that
 * fits a search is not said to only come close.
 */
function paperWords(t: Translate, sources: readonly SparkSource[]): string[] {
  const idsOf = (close: boolean) =>
    foundPapersOf(sources)
      .lists.filter((list) => list.close === close)
      .flatMap(({ papers }) => papers.map(({ id }) => id));
  const fits = new Set(idsOf(false));
  const exact = fits.size;
  const near = new Set(idsOf(true).filter((id) => !fits.has(id))).size;
  return [
    ...(exact > 0 ? [t("found.announce", { count: exact })] : []),
    ...(near > 0 ? [t("found.announceClose", { count: near })] : []),
  ];
}

/** What is said about the places under an answer: that a button is there, and what it opens. */
function offerWords(t: Translate, offers: readonly OpenOffer[]): string[] {
  const buttons = offers
    .filter((offer) => offer.to !== null)
    .map(({ what }) => t("opens.button", { what }));
  const without = offers
    .filter((offer) => offer.to === null)
    .map(({ what }) => t("opens.unavailable", { what }));
  if (buttons.length === 0) return without;
  const there = { count: buttons.length, list: buttons.join("; ") };
  return [t("opens.announce", there), ...without];
}

/**
 * The one thing said aloud when a turn's result arrives: Spark's text, what is
 * listed and the buttons under it, or the line that says why there is no answer.
 */
export function announcementOf(
  t: Translate,
  turn: Turn,
  offers: readonly OpenOffer[] = [],
): string {
  if (turn.phase === "answered" && turn.answer !== null) {
    const text = plainTextOf(parseSparkText(turn.answer.text));
    return [
      `${t("thread.spark")}: ${text}`,
      ...paperWords(t, turn.answer.sources),
      ...offerWords(t, offers),
    ].join(" ");
  }
  if (turn.phase === "failed" && turn.answer !== null) {
    return failureWords(t, turn.answer.errorCode);
  }
  if (turn.phase === "problem" && turn.problem !== null) {
    return problemWords(t, turn.problem);
  }
  return "";
}
