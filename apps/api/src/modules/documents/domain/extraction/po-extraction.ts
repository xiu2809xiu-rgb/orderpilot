import {
  DOCUMENT_EXTRACTION_LIMITS,
  DOCUMENT_EXTRACTION_WARNINGS,
  PO_DOCUMENT_FIELD_KINDS,
  PO_DOCUMENT_REQUIRED_KEYS,
  documentFieldId,
  type DocumentEvidenceOutcome,
  type DocumentExtractionWarning,
  type DocumentFieldCertainty,
  type DocumentFieldGroup,
  type DocumentFieldReason,
  type PoDocumentFieldKey,
} from "@orderpilot/shared";
import type { Box } from "../text-layer.js";
import { ConfidenceScorer, type CheckCap } from "./confidence-scorer.js";
import { PoCrossChecks } from "./cross-checks.js";
import { EvidenceVerifier, MAX_MATCH_WORK } from "./evidence-verifier.js";
import {
  ONE_PIECE_KINDS,
  SINGLE_ROW_KEYS,
  groupOf,
  reviewOrder,
} from "./field-order.js";
import { InstructionTextScan } from "./instruction-scan.js";
import type { ModelCell, PoModelAnswer } from "./po-model-schema.js";
import { cellsOf, documentCapsOf, isPrinted } from "./po-cells.js";
import { PoFieldChecks, type FieldDraft } from "./po-field-checks.js";
import { plainText } from "./prompt-text.js";
import type { ReadPage } from "./segment-index.js";
import type { WorkBudget } from "./text-match.js";
import { ValueNormaliser } from "./value-normaliser.js";

// The rules that turn a model's read of a customer PO into fields: where each
// value is printed, what it says, and how far to trust it (ADR 0078). Nothing
// here calls a model, a database or a clock.

const CLAIM_CHARACTERS = 200;
const REQUIRED: ReadonlySet<PoDocumentFieldKey> = new Set(
  PO_DOCUMENT_REQUIRED_KEYS,
);
/** With no line left, these are what the first line would have needed. */
const NEEDED_LINE_KEYS: readonly PoDocumentFieldKey[] = [
  "lines.partNumber",
  "lines.quantity",
  "lines.unitPrice",
];

/** One field of a PO as it is shown to a person for review. */
export interface ExtractedField {
  readonly key: PoDocumentFieldKey;
  /** "poNumber" or "lines.unitPrice[0]", as the ground truth of the demos writes it. */
  readonly id: string;
  readonly group: DocumentFieldGroup;
  readonly lineIndex: number | null;
  readonly required: boolean;
  /** Read from the page by rule. Null when absent, when it reads two ways, and when a required field is not printed. */
  readonly value: string | null;
  /** The page's own text of the value. Null when absent or not printed. */
  readonly printed: string | null;
  /** The reader's words, only when the value was not found on the page: never normalised, never a value. */
  readonly claimed: string | null;
  readonly evidence: DocumentEvidenceOutcome;
  readonly segmentIds: readonly string[];
  readonly page: number | null;
  readonly box: Box | null;
  readonly certainty: DocumentFieldCertainty | null;
  /** From 0 to 0.98, never 1. */
  readonly confidence: number;
  readonly uncertain: boolean;
  readonly reasons: readonly DocumentFieldReason[];
}

export type PoExtractionOutcome =
  | {
      readonly ok: true;
      readonly fields: readonly ExtractedField[];
      readonly warnings: readonly DocumentExtractionWarning[];
      /** The lines kept, after the empty ones are dropped. */
      readonly lines: number;
    }
  | { readonly ok: false; readonly reason: "lines_over_limit" };

export interface AssemblerParts {
  readonly scorer?: ConfidenceScorer;
  readonly normaliser?: ValueNormaliser;
  readonly checks?: PoCrossChecks;
  readonly scan?: InstructionTextScan;
  readonly workBudget?: WorkBudget;
}

function missing(
  key: PoDocumentFieldKey,
  lineIndex: number | null,
): ExtractedField {
  return {
    key,
    id: documentFieldId(key, lineIndex),
    group: groupOf(key),
    lineIndex,
    required: true,
    value: null,
    printed: null,
    claimed: null,
    evidence: "not_printed",
    segmentIds: [],
    page: null,
    box: null,
    certainty: null,
    confidence: 0,
    uncertain: true,
    reasons: ["required_missing"],
  };
}

export class PoExtractionAssembler {
  private readonly scorer: ConfidenceScorer;
  private readonly normaliser: ValueNormaliser;
  private readonly checks: PoFieldChecks;
  private readonly scan: InstructionTextScan;
  private readonly workBudget: WorkBudget | undefined;

  constructor(parts: AssemblerParts = {}) {
    this.scorer = parts.scorer ?? new ConfidenceScorer();
    this.normaliser = parts.normaliser ?? new ValueNormaliser();
    this.checks = new PoFieldChecks(parts.checks ?? new PoCrossChecks());
    this.scan = parts.scan ?? new InstructionTextScan();
    this.workBudget = parts.workBudget;
  }

  assemble(
    answer: PoModelAnswer,
    pages: readonly ReadPage[],
  ): PoExtractionOutcome {
    if (
      answer.lines.length > DOCUMENT_EXTRACTION_LIMITS.maxLines ||
      answer.warnings.includes("too_many_lines")
    ) {
      return { ok: false, reason: "lines_over_limit" };
    }
    const flagged = this.scan.scan(pages);
    const verifier = new EvidenceVerifier(
      pages,
      this.workBudget ?? { left: MAX_MATCH_WORK },
    );
    const { cells, lines } = cellsOf(answer);

    const missingFields: ExtractedField[] = [];
    const drafts: FieldDraft[] = [];
    for (const { key, lineIndex, cell } of cells) {
      if (isPrinted(cell))
        drafts.push(this.draftOf(key, lineIndex, cell, verifier));
      else if (REQUIRED.has(key)) missingFields.push(missing(key, lineIndex));
    }
    if (lines === 0) {
      for (const key of NEEDED_LINE_KEYS) missingFields.push(missing(key, 0));
    }

    const linesDoNotAddUp = this.checks.apply(drafts, lines);
    const documentCaps = documentCapsOf(pages, flagged);
    const scored = drafts.map((draft) =>
      this.fieldOf(draft, flagged, documentCaps),
    );

    const warned = new Set<DocumentExtractionWarning>(answer.warnings);
    if (flagged.size > 0) warned.add("instruction_like_text");
    if (linesDoNotAddUp) warned.add("lines_do_not_add_up");
    return {
      ok: true,
      fields: [...missingFields, ...scored].sort(reviewOrder),
      warnings: DOCUMENT_EXTRACTION_WARNINGS.filter((w) => warned.has(w)),
      lines,
    };
  }

  /** Verifies one printed cell against the page and reads its value from what the page prints. */
  private draftOf(
    key: PoDocumentFieldKey,
    lineIndex: number | null,
    cell: NonNullable<ModelCell>,
    verifier: EvidenceVerifier,
  ): FieldDraft {
    const kind = PO_DOCUMENT_FIELD_KINDS[key];
    const evidence = verifier.verify(cell, {
      onePiece: ONE_PIECE_KINDS.has(kind),
      oneRow: SINGLE_ROW_KEYS.has(key),
      signed: kind === "money" || kind === "quantity",
    });
    // Only the page's text is read: whatever the model said the value was, it is not used.
    const printed = evidence.outcome === "absent" ? null : evidence.printed;
    const reading =
      printed === null ? null : this.normaliser.read(kind, printed);
    return {
      key,
      lineIndex,
      kind,
      certainty: cell.certainty,
      evidence,
      printed,
      claimed:
        printed === null
          ? Array.from(plainText(cell.text)).slice(0, CLAIM_CHARACTERS).join("")
          : null,
      value: reading?.ok === true ? reading.value : null,
      reading,
      caps: [],
      confirms: [],
    };
  }

  private fieldOf(
    draft: FieldDraft,
    flagged: ReadonlySet<string>,
    documentCaps: readonly CheckCap[],
  ): ExtractedField {
    const score = this.scorer.score({
      kind: draft.kind,
      certainty: draft.certainty,
      evidence: draft.evidence,
      instruction: draft.evidence.segmentIds.some((id) => flagged.has(id)),
      reading: draft.reading,
      caps: [...draft.caps, ...documentCaps],
      confirms: draft.confirms,
    });
    return {
      key: draft.key,
      id: documentFieldId(draft.key, draft.lineIndex),
      group: groupOf(draft.key),
      lineIndex: draft.lineIndex,
      required: REQUIRED.has(draft.key),
      value: draft.value,
      printed: draft.printed,
      claimed: draft.claimed,
      evidence: draft.evidence.outcome,
      segmentIds: draft.evidence.segmentIds,
      page: draft.evidence.page,
      box: draft.evidence.box,
      certainty: draft.certainty,
      ...score,
    };
  }
}
