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
  /** The order stands still until the customer sends a revised PO. */
  waitsForPo?: boolean;
  /** The name of the stage, which stands right above the sentence. */
  stageLabel: string;
}

/**
 * What the checks say is wrong, the first to be said first. Two papers of the
 * order that differ come before anything else, by their names. Any other
 * failure is said by its rule's label, so that of a rule nobody has worded is
 * said too. One that is only a warning says nothing here: every sample order
 * has a price that is not the item catalogue's, and that holds no order. The
 * Checks tab lists every check.
 */
function whyFailed(t: TFunction, checks: readonly CheckResult[]): string[] {
  const papers: string[] = [];
  const others: string[] = [];
  for (const check of checks) {
    if (check.outcome !== "fail") continue;
    const pair = papersThatDiffer(check);
    if (pair) {
      papers.push(
        t("order.status.why.differs", {
          paper: t(`order.status.why.paper.${pair.paper}`),
          partner: t(`documents.partner.${pair.partner}`),
        }),
      );
    } else if (checkKind(check) === "destructive") {
      others.push(t("order.status.why.checkOther", { label: check.ruleLabel }));
    }
  }
  return [...papers, ...others];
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
 * page's own facts already, so this says only what they do not. A reason that
 * the stage's own name gives already makes way for the next one. When there is
 * no other, it is still the answer, because the order is held: the card then
 * leaves it out. With no reason there is nothing left for it to add, so it says
 * nothing. An order that is held for its stock alone also says what it waits
 * for.
 */
export function statusSentence(t: TFunction, input: StatusInput): string {
  // The stock sentence is whole: it already says that no team holds the order.
  if (input.asStock) return whyShort(t, input.detail, "stock") ?? "";
  const reasons = [whyShort(t, input.detail), ...whyFailed(t, input.checks)]
    .filter((why) => why !== null)
    .map((why) => t("order.status.whyOnly", { why }));
  const news = reasons.find((why) => !repeatsStage(why, input.stageLabel));
  if (input.waitsForPo) {
    const waits = t("order.status.waitsForPo");
    return news ? `${news} ${waits}` : waits;
  }
  return news ?? reasons[0] ?? "";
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
