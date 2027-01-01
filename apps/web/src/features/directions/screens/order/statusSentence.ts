import type { CheckResult, SalesOrderDetail } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { formatQuantity } from "@/lib/format";
import { checkKind } from "./checkKind";
import { papersThatDiffer } from "./comparedWith";

export interface StatusInput {
  /** The order's shortage, if the data names one. */
  detail: Pick<SalesOrderDetail, "shortage" | "shortageCount" | "lines"> | null;
  /** The checks the tracker ran on the order. */
  checks: readonly CheckResult[];
  /**
   * The order is held by no team, so a shortage is stock information and not
   * the reason it is held: it is worded as one, and no check is read.
   */
  asStock?: boolean;
}

/**
 * What the checks say is wrong, or null when nothing is. Two papers of the
 * order that differ speak first, by their names. Any other failure is said by
 * its rule's label, so a new rule never makes the page silent. One that is only
 * a warning says nothing here: every sample order has a price that is not the
 * item catalogue's, and that holds no order. The Checks tab lists every check.
 */
function whyFailed(
  t: TFunction,
  checks: readonly CheckResult[],
): string | null {
  const failed = checks.filter((check) => check.outcome === "fail");
  const papers = failed.map(papersThatDiffer).find((pair) => pair !== null);
  if (papers) {
    return t("order.status.why.differs", {
      paper: t(`order.status.why.paper.${papers.paper}`),
      partner: t(`documents.partner.${papers.partner}`),
    });
  }
  const other = failed.find((check) => checkKind(check) === "destructive");
  return other
    ? t("order.status.why.checkOther", { label: other.ruleLabel })
    : null;
}

/**
 * The shortage in words, or null when the order's data names none. `scope` is
 * the group of keys: "why" says it as the reason for a hold, "stock" says it as
 * a fact about stock that no team is acting on.
 */
function whyShort(
  t: TFunction,
  detail: StatusInput["detail"],
  scope: "why" | "stock" = "why",
): string | null {
  const gap = detail?.shortage;
  if (!detail || !gap) return null;
  // Items are matched on their Navision number, never on a name.
  const line = detail.lines.find(
    (candidate) => candidate.itemNo === gap.itemNo,
  );
  const values = {
    quantity: formatQuantity(gap.shortBy),
    item: line?.description ?? gap.itemNo,
  };
  return detail.shortageCount > 1
    ? t(`order.status.${scope}.shortMore`, {
        ...values,
        count: detail.shortageCount - 1,
      })
    : t(`order.status.${scope}.short`, values);
}

/**
 * The one thing that is wrong with the order, when the data gives one: a
 * shortage, or else what the checks found. Current Stage and Held at are the
 * page's own facts already, so this says only what they do not. With no reason there is
 * nothing left for it to add, so it says nothing.
 */
export function statusSentence(t: TFunction, input: StatusInput): string {
  // The stock sentence is whole: it already says that no team holds the order.
  if (input.asStock) return whyShort(t, input.detail, "stock") ?? "";
  const why = whyShort(t, input.detail) ?? whyFailed(t, input.checks);
  return why ? t("order.status.whyOnly", { why }) : "";
}

/** The words without what a sentence has and a stage's name does not. */
const bare = (words: string) =>
  words.toLowerCase().replace(/^the /, "").replace(/\.$/, "");

/**
 * Whether the sentence only says the stage's own words again, such as "The
 * packing list differs from the PO." under "Packing list differs from the PO".
 */
export function repeatsStage(sentence: string, stageLabel: string): boolean {
  return bare(sentence) === bare(stageLabel);
}
