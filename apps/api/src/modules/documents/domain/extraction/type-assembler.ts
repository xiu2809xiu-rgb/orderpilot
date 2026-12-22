import {
  DOCUMENT_TYPE_REASONS,
  isUncertain,
  type ClassifiedDocumentType,
  type DocumentFieldCertainty,
  type DocumentTypeEvidence,
  type DocumentTypeReason,
} from "@orderpilot/shared";
import type { Box } from "../text-layer.js";
import type { TypeAnswer } from "./classify-wire-schema.js";
import { CEILINGS, ConfidenceScorer } from "./confidence-scorer.js";
import {
  EvidenceVerifier,
  MAX_MATCH_WORK,
  type Evidence,
} from "./evidence-verifier.js";
import { InstructionTextScan } from "./instruction-scan.js";
import { documentCapsOf } from "./field-cells.js";
import type { ReadPage } from "./segment-index.js";
import type { WorkBudget } from "./text-match.js";
import { isTitle, namedTypesOf } from "./type-words.js";

// Turns the reader's answer into a scored type (A-1, ADR 0095). The model
// names a type and cites the words that show it; the server finds those words
// on the page and caps the confidence with the rules of ADR 0078 and two of
// its own: the cited pieces must read as a title, and must name exactly the
// type claimed. A type is never certain: the ceilings top out at 0.98.

/** What is stored of a type. Never the words: the page draws the box instead. */
export interface ScoredType {
  readonly type: ClassifiedDocumentType;
  readonly certainty: DocumentFieldCertainty;
  readonly confidence: number;
  readonly uncertain: boolean;
  readonly reasons: readonly DocumentTypeReason[];
  readonly evidence: DocumentTypeEvidence;
  readonly segmentIds: readonly string[];
  readonly page: number | null;
  readonly box: Box | null;
}

const NOT_CITED: Evidence = {
  outcome: "absent",
  segmentIds: [],
  page: null,
  box: null,
  printed: null,
  hidden: [],
  rotated: false,
  modelRead: null,
  idsDropped: false,
  spots: [],
};

export class TypeAssembler {
  private readonly scorer = new ConfidenceScorer();
  private readonly scan = new InstructionTextScan();

  constructor(private readonly workBudget: WorkBudget | null = null) {}

  assemble(answer: TypeAnswer, pages: readonly ReadPage[]): ScoredType {
    const flagged = this.scan.scan(pages);
    // One row, because a title is printed on one: a quote cannot be stitched from two rows.
    const evidence =
      answer.title === null
        ? NOT_CITED
        : new EvidenceVerifier(
            pages,
            this.workBudget ?? { left: MAX_MATCH_WORK },
          ).verify(answer.title, { onePiece: false, oneRow: true });
    const scored = this.scorer.score({
      kind: "text",
      certainty: answer.certainty,
      evidence,
      instruction: evidence.segmentIds.some((id) => flagged.has(id)),
      reading: null,
      caps: documentCapsOf(pages, flagged),
      confirms: [],
    });

    const reasons = new Set<string>(scored.reasons);
    const ceilings: number[] = [scored.confidence];
    if (evidence.outcome !== "absent") {
      // Whole pieces, not the matched words: a quote is accepted anywhere
      // inside a cited piece, so "Invoice" quoted from "Invoice to" is exact.
      const cited = citedTextOf(evidence.segmentIds, pages);
      const named = namedTypesOf(cited);
      const names =
        answer.type === "OTHER"
          ? named.length === 0
          : named.length === 1 && named[0] === answer.type;
      if (!names) {
        reasons.add("title_does_not_name_type");
        ceilings.push(CEILINGS.typeNotNamed);
      }
      if (!isTitle(cited)) {
        reasons.add("cited_words_not_a_title");
        ceilings.push(CEILINGS.notATitle);
      }
    }
    const confidence = Math.min(...ceilings, CEILINGS.exact);
    return {
      type: answer.type,
      certainty: answer.certainty,
      confidence,
      uncertain: isUncertain(confidence),
      reasons: DOCUMENT_TYPE_REASONS.filter((reason) => reasons.has(reason)),
      evidence: evidence.outcome,
      segmentIds: evidence.segmentIds,
      page: evidence.page,
      box: evidence.box,
    };
  }
}

/** The whole text of the cited pieces, in reading order, joined by spaces. Never stored. */
function citedTextOf(
  segmentIds: readonly string[],
  pages: readonly ReadPage[],
): string {
  const wanted = new Set(segmentIds);
  return pages
    .flatMap((page) => page.segments)
    .filter((segment) => wanted.has(segment.id))
    .map((segment) => segment.text)
    .join(" ");
}
