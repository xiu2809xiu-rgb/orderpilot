import {
  isUncertain,
  type ClassifiedDocumentType,
  type DocumentTypeReason,
} from "@orderpilot/shared";

// Whether a type goes on to the PO reader, and whether a person must choose it
// (A-1, ADR 0095). Pure, and shared by the fields job, the decision and the
// view, so the three cannot disagree.

/** What the rules read of a stored type. */
export interface RoutingFacts {
  /** What the reader said. */
  readonly type: ClassifiedDocumentType;
  /** What the type scored, 0 to 0.98. */
  readonly confidence: number;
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
 * speaks to the reader, the cited words are not a title or name another type,
 * the reader or the line was unsure, or the document hides or speaks
 * elsewhere. Each one also caps the confidence, so the confidence test below is
 * the second guard. A page read by a model (a photo or a scan, ADR 0085) caps
 * the confidence too, but that is doubt about how the text was read, not about
 * the type, so alone it does not stop the PO reader: the fields it reads are
 * all drafts a person confirms.
 */
const STOPS_A_PO_DRAFT: readonly DocumentTypeReason[] = [
  "not_found_on_page",
  "hidden_text",
  "instruction_text",
  "title_does_not_name_type",
  "cited_words_not_a_title",
  "reader_unsure",
  "line_unsure",
  "line_faint",
  "close_match",
  "document_hidden_text",
  "document_instruction_text",
];

/** Reasons that make the type one a person must choose, not confirm. */
const MUST_BE_CHOSEN: readonly DocumentTypeReason[] = [
  "hidden_text",
  "instruction_text",
];

/**
 * Whether the PO reader runs. A decided type goes on only when it is a
 * customer PO: a person said so, whatever the reader cited. A draft goes on
 * only when it is a customer PO, is not uncertain and has none of the reasons
 * above: a type that is doubtful rests at review for a person, before a second
 * model call is made.
 */
export function readsPoFields(facts: RoutingFacts): boolean {
  if (facts.decidedType !== null) return facts.decidedType === "CUSTOMER_PO";
  if (facts.type !== "CUSTOMER_PO" || facts.unknownReasons) return false;
  const modelRead = facts.reasons.includes("text_read_by_model");
  if (isUncertain(facts.confidence) && !modelRead) return false;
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
