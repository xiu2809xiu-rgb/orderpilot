import type { CheckResult, DocumentType } from "@orderpilot/shared";
import { checkKind, differenceTone, type DifferenceTone } from "./checkKind";

/** What a document of an order is compared with. Each has words of its own in `documents.partner`. */
const PARTNERS = [
  "CUSTOMER_PO",
  "PROFORMA_INVOICE",
  "PACKING_LIST",
  "BUSINESS_CENTRAL",
] as const;
export type Partner = (typeof PARTNERS)[number];

/** A check found a difference, those that compared it found none, or none has compared it yet. */
export type MatchState = "differs" | "matches" | "unchecked";

export interface Comparison {
  state: MatchState;
  /** What it was compared with, or null when the results do not say. */
  partner: Partner | null;
  /** How loud its differences are, when it has any. */
  tone: DifferenceTone | null;
}

/**
 * A check is about the later of the two documents it compares: a packing list
 * that differs from the PO says so of itself, and nothing of the PO. The PO has
 * no earlier one, so the checks about it are those against Business Central. A
 * result that does not name its two sides is about every document it read.
 */
function isAbout(check: CheckResult, type: DocumentType): boolean {
  const later = check.pair?.to.type ?? type;
  return later === type || later === "BUSINESS_CENTRAL";
}

function partnerOf({ pair }: CheckResult): Partner | null {
  const other =
    pair?.to.type === "BUSINESS_CENTRAL" ? pair.to.type : pair?.from.type;
  return PARTNERS.find((partner) => partner === other) ?? null;
}

/**
 * What a failed check found a document to differ from. Never Business Central:
 * a check against it may be about the stock or the credit limit, and then the
 * document says nothing wrong.
 */
function differsFrom(
  check: CheckResult,
): Exclude<Partner, "BUSINESS_CENTRAL"> | null {
  const partner = partnerOf(check);
  return partner === "BUSINESS_CENTRAL" ? null : partner;
}

/** The papers an order gets after its PO. Each has words of its own in `order.status.why.paper`. */
const LATER_PAPERS = [
  "PROFORMA_INVOICE",
  "PACKING_LIST",
  "SALES_INVOICE",
  "AWB",
  "BILL_OF_LADING",
] as const;

/** The two papers of the order that a failed check compared, or null when it was about something else or does not say. */
export function papersThatDiffer(check: CheckResult) {
  const paper = LATER_PAPERS.find((type) => type === check.pair?.to.type);
  const partner = differsFrom(check);
  return paper && partner ? { paper, partner } : null;
}

/**
 * How a document stands, from the checks that read it. Only a check that found
 * a difference makes it differ: one that still waits for the next document has
 * compared nothing. When every check that read it is about another document, all
 * of them count and no partner is named.
 */
export function comparisonOf(
  type: DocumentType,
  readBy: readonly CheckResult[],
): Comparison {
  const about = readBy.filter((check) => isAbout(check, type));
  const checks = about.length > 0 ? about : readBy;
  const failed = checks.filter((check) => check.outcome === "fail");
  const passed = checks.filter((check) => check.outcome === "pass");
  const partners =
    failed.length > 0 ? failed.map(differsFrom) : passed.map(partnerOf);
  return {
    state:
      failed.length > 0
        ? "differs"
        : passed.length > 0
          ? "matches"
          : "unchecked",
    partner:
      about.length > 0
        ? (partners.find((partner) => partner !== null) ?? null)
        : null,
    tone: differenceTone(failed.map(checkKind)),
  };
}
