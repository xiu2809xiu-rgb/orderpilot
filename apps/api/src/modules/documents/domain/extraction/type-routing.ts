import {
  DOCUMENT_TYPES_READ_NOW,
  isReadable,
  isUncertain,
  type ClassifiedDocumentType,
  type DocumentTypeReason,
  type ReadableDocumentType,
} from "@orderpilot/shared";

// Which reader a type goes on to, and whether a person must choose it (A-1,
// ADR 0095; A-2, ADR 0096). Pure, and shared by the fields job, the decision
// and the view, so the three cannot disagree.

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

/**
 * Reasons that leave a type uncertain by themselves without stopping it
 * outright: the reader was only probably right, or the cited words were found
 * away from the pieces it cited. Elsewhere their caps fail the confidence test.
 * On a page read by a model the model-read cap fails that test whatever the
 * type, so there these reasons are read in its place.
 */
const DOUBTS_BESIDE_A_MODEL_READ: readonly DocumentTypeReason[] = [
  "reader_probable",
  "found_elsewhere",
];

/** Reasons that make the type one a person must choose, not confirm. */
const MUST_BE_CHOSEN: readonly DocumentTypeReason[] = [
  "hidden_text",
  "instruction_text",
];

/**
 * Which reader runs next, or null when none does. A decided type is read as
 * itself when it is a type read now: a person said so, whatever the reader
 * cited. A draft goes on only when it is a customer PO, has none of the
 * stopping reasons and is not uncertain (on a page read by a model: has
 * neither doubt read in place of the confidence). A draft of any other type
 * is never read before a person decides it, whatever its evidence: they share
 * one layout and differ by a title word, so a wrong type is changed before any
 * field exists, and a person's word, not model output, picks the prompt that
 * runs next (ADR 0096). A type that is doubtful rests at review for a person,
 * before a second model call is made.
 *
 * `readNow` is the list of types whose reader is switched on; tests pass
 * their own to hold each switch.
 */
export function readerOf(
  facts: RoutingFacts,
  readNow: readonly ReadableDocumentType[] = DOCUMENT_TYPES_READ_NOW,
): ReadableDocumentType | null {
  if (facts.decidedType !== null) {
    return isReadable(facts.decidedType) && readNow.includes(facts.decidedType)
      ? facts.decidedType
      : null;
  }
  if (!readNow.includes("CUSTOMER_PO")) return null;
  return draftPoGoesOn(facts) ? "CUSTOMER_PO" : null;
}

function draftPoGoesOn(facts: RoutingFacts): boolean {
  if (facts.type !== "CUSTOMER_PO" || facts.unknownReasons) return false;
  if (facts.reasons.some((reason) => STOPS_A_PO_DRAFT.includes(reason))) {
    return false;
  }
  if (facts.reasons.includes("text_read_by_model")) {
    return !facts.reasons.some((reason) =>
      DOUBTS_BESIDE_A_MODEL_READ.includes(reason),
    );
  }
  return !isUncertain(facts.confidence);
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
