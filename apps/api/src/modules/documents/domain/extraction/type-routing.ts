import type {
  ClassifiedDocumentType,
  DocumentTypeReason,
} from "@orderpilot/shared";

// Whether a type goes on to the PO reader, and whether a person must choose it
// (A-1, ADR 0095). Pure, and shared by the fields job, the decision and the
// view, so the three cannot disagree.

/** What the rules read of a stored type. */
export interface RoutingFacts {
  /** What the reader said. */
  readonly type: ClassifiedDocumentType;
  /** The known reasons only. */
  readonly reasons: readonly DocumentTypeReason[];
  /** A reason was stored that this build does not know: the worst case. */
  readonly unknownReasons: boolean;
  /** What a person decided, or null while the type is a draft. */
  readonly decidedType: ClassifiedDocumentType | null;
}

/**
 * Reasons that stop a draft Customer PO going on without a person: nothing
 * printed was found, a cited piece is one a person may not see or one that
 * speaks to the reader, or the cited words name another type.
 */
const STOPS_A_PO_DRAFT: readonly DocumentTypeReason[] = [
  "not_found_on_page",
  "hidden_text",
  "instruction_text",
  "title_does_not_name_type",
];

/** Reasons that make the type one a person must choose, not confirm. */
const MUST_BE_CHOSEN: readonly DocumentTypeReason[] = [
  "hidden_text",
  "instruction_text",
];

/**
 * Whether the PO reader runs. A decided type goes on only when it is a
 * customer PO: a person said so, whatever the reader cited. A draft goes on
 * only when it is a customer PO and what is printed shows it. A weaker reason
 * (cited words that are not a title, document-wide caps, model-read text)
 * only lowers the confidence: the person still decides the type.
 */
export function readsPoFields(facts: RoutingFacts): boolean {
  if (facts.decidedType !== null) return facts.decidedType === "CUSTOMER_PO";
  if (facts.type !== "CUSTOMER_PO" || facts.unknownReasons) return false;
  return !facts.reasons.some((reason) => STOPS_A_PO_DRAFT.includes(reason));
}

/**
 * Confirm type is refused and the person chooses: the type was read from text
 * a person may not see, or from text that speaks to the reader, or a reason
 * was stored that this build cannot read.
 */
export function mustBeChosen(
  facts: Pick<RoutingFacts, "reasons" | "unknownReasons">,
): boolean {
  return (
    facts.unknownReasons ||
    facts.reasons.some((reason) => MUST_BE_CHOSEN.includes(reason))
  );
}
