import {
  DOCUMENT_FIELD_CERTAINTIES,
  DOCUMENT_FIELD_REASONS,
  isUncertain,
  type DocumentFieldCertainty,
  type DocumentFieldReason,
  type DocumentValueKind,
} from "@orderpilot/shared";
import type { Evidence } from "./evidence-verifier.js";
import type { Reading } from "./reading.js";

// Confidence is the reader's word, capped by what the page shows (ADR 0078,
// decision 4). A model's number is not used: a model writes 0.87 for anything.
// The score is the lowest of the level the reader's word earns and every
// ceiling that applies, so a page can only lower it, a document cannot talk it
// up, and no arithmetic makes a value that is not one of these constants.

/** What each word of the reader is worth. Step 8 of plan #486 measures and tunes these. */
export const CERTAINTY_LEVELS: Readonly<
  Record<DocumentFieldCertainty, number>
> = { clear: 0.95, probable: 0.8, unsure: 0.55 };

export const CEILINGS = {
  exact: 0.98,
  exactSeveral: 0.95,
  normalised: 0.92,
  relocated: 0.85,
  close: 0.75,
  absent: 0.4,
  hidden: 0.45,
  instruction: 0.45,
  ambiguous: 0.5,
  badFormat: 0.5,
  customerIsSupplier: 0.5,
  crossCheck: 0.6,
  notChecked: 0.85,
  currencySymbol: 0.85,
  documentHidden: 0.85,
  documentInstruction: 0.85,
  /** A value cited from a line a model read from a picture, whatever its legibility (ADR 0085). */
  modelRead: 0.85,
  modelReadFaint: 0.7,
  modelReadUnsure: 0.45,
  /** A type whose cited words name another type, or two (A-1, ADR 0095). The field scorer does not use it. */
  typeNotNamed: 0.6,
  /** A type whose cited words are not a title: "Invoice to" is not one. */
  notATitle: 0.6,
} as const;

/** What a check of the whole order says about one field. */
export type CheckCap =
  | "line_does_not_multiply"
  | "line_rows_differ"
  | "total_does_not_add_up"
  | "same_text_in_two_lines"
  | "customer_is_supplier"
  | "line_not_checked"
  | "total_not_checked"
  | "due_does_not_add_up"
  | "due_not_checked"
  | "document_hidden_text"
  | "document_instruction_text"
  | "text_read_by_model";

export interface ScoreFacts {
  readonly kind: DocumentValueKind;
  readonly certainty: DocumentFieldCertainty;
  readonly evidence: Pick<
    Evidence,
    "outcome" | "segmentIds" | "hidden" | "idsDropped" | "modelRead"
  >;
  /** A segment the value comes from was found by the instruction scan. */
  readonly instruction: boolean;
  /** Null when the value is absent from the page: there was nothing to read. */
  readonly reading: Reading | null;
  readonly caps: readonly CheckCap[];
  readonly confirms: readonly ("line_adds_up" | "total_adds_up")[];
}

export interface Score {
  readonly confidence: number;
  readonly uncertain: boolean;
  readonly reasons: readonly DocumentFieldReason[];
}

/** A cap named by a check, with the reason it gives and the ceiling it sets. */
const CAP_CEILINGS: Readonly<Record<CheckCap, number>> = {
  line_does_not_multiply: CEILINGS.crossCheck,
  line_rows_differ: CEILINGS.crossCheck,
  total_does_not_add_up: CEILINGS.crossCheck,
  same_text_in_two_lines: CEILINGS.crossCheck,
  customer_is_supplier: CEILINGS.customerIsSupplier,
  line_not_checked: CEILINGS.notChecked,
  total_not_checked: CEILINGS.notChecked,
  due_does_not_add_up: CEILINGS.crossCheck,
  due_not_checked: CEILINGS.notChecked,
  document_hidden_text: CEILINGS.documentHidden,
  document_instruction_text: CEILINGS.documentInstruction,
  text_read_by_model: CEILINGS.modelRead,
};

const READ_KINDS: readonly DocumentValueKind[] = [
  "date",
  "money",
  "quantity",
  "currency",
];

export class ConfidenceScorer {
  constructor(
    private readonly levels: Readonly<
      Record<DocumentFieldCertainty, number>
    > = CERTAINTY_LEVELS,
  ) {
    for (const certainty of DOCUMENT_FIELD_CERTAINTIES) {
      const level = levels[certainty];
      if (!(level > 0 && level < 1)) {
        throw new RangeError(
          `The level of "${certainty}" must be above 0 and below 1.`,
        );
      }
    }
  }

  score(facts: ScoreFacts): Score {
    const { evidence, reading } = facts;
    const reasons = new Set<DocumentFieldReason>();
    const ceilings: number[] = [this.levels[facts.certainty]];
    const apply = (
      reason: DocumentFieldReason,
      ceiling: number | null,
    ): void => {
      reasons.add(reason);
      if (ceiling !== null) ceilings.push(ceiling);
    };

    if (evidence.outcome === "absent")
      apply("not_found_on_page", CEILINGS.absent);
    if (evidence.hidden.length > 0) apply("hidden_text", CEILINGS.hidden);
    if (facts.instruction) apply("instruction_text", CEILINGS.instruction);
    if (reading !== null && !reading.ok) {
      if (reading.problem === "date_ambiguous") {
        apply("date_ambiguous", CEILINGS.ambiguous);
      } else if (reading.problem === "number_ambiguous") {
        apply("number_ambiguous", CEILINGS.ambiguous);
      } else {
        apply("bad_format", CEILINGS.badFormat);
      }
    }
    if (facts.certainty === "unsure") apply("reader_unsure", null);
    if (facts.certainty === "probable") apply("reader_probable", null);
    if (evidence.outcome === "close") apply("close_match", CEILINGS.close);
    if (evidence.outcome === "relocated")
      apply("found_elsewhere", CEILINGS.relocated);
    if (reading?.ok === true && reading.fromSymbol) {
      apply("currency_from_symbol", CEILINGS.currencySymbol);
    }
    for (const cap of facts.caps) apply(cap, CAP_CEILINGS[cap]);
    if (evidence.outcome === "normalised") {
      apply("matched_ignoring_spacing", CEILINGS.normalised);
    }
    if (evidence.idsDropped) apply("ids_dropped", null);
    // What a model read from a picture is a claim about the paper, and the
    // evidence check only proves the second model copied the first one. So
    // nothing below can lift it: a positive is not even named for it.
    const modelRead = evidence.modelRead;
    if (modelRead !== null) {
      apply("text_read_by_model", CEILINGS.modelRead);
      if (modelRead === "faint") apply("line_faint", CEILINGS.modelReadFaint);
      if (modelRead === "unsure")
        apply("line_unsure", CEILINGS.modelReadUnsure);
    }
    if (evidence.outcome === "exact" && modelRead === null) {
      const several = evidence.segmentIds.length > 1;
      apply(
        "found_where_pointed",
        several ? CEILINGS.exactSeveral : CEILINGS.exact,
      );
    }
    if (
      modelRead === null &&
      reading?.ok === true &&
      READ_KINDS.includes(facts.kind)
    ) {
      apply("format_checked", null);
    }
    if (modelRead === null) {
      for (const confirm of facts.confirms) apply(confirm, null);
    }

    const confidence = Math.min(...ceilings);
    return {
      confidence,
      uncertain: isUncertain(confidence),
      reasons: DOCUMENT_FIELD_REASONS.filter((reason) => reasons.has(reason)),
    };
  }
}
