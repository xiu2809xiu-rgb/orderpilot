import type {
  DocumentCleared,
  DocumentClassification,
  DocumentExtractionWarning,
  DocumentFieldReason,
  DocumentFields,
  DocumentFoundField,
  DocumentModelRead,
  DocumentStatus,
  ReadableDocumentType,
} from "@orderpilot/shared";
import { DecidedChecks } from "./decided-checks.js";
import { FieldReview, type ReviewField } from "./field-review.js";

/** A stored field: what the reader found, and what the person decided beside it. */
export type StoredField = Omit<DocumentFoundField, "review"> & ReviewField;

/** The parts of a document the page reads along with its fields. */
export interface ReviewedDocument {
  readonly id: string;
  readonly status: DocumentStatus;
  readonly version: number;
  readonly confirmedAt: Date | null;
  readonly confirmedById: string | null;
  readonly orderNo: string | null;
}

/** The extraction behind a document, as it was stored. */
export interface ReviewedExtraction {
  /** The type whose reader read the fields: the checks over decided values follow it. */
  readonly readAs: ReadableDocumentType;
  readonly mock: boolean;
  readonly model: string;
  readonly promptVersion: string;
  readonly createdAt: Date;
  readonly lineCount: number;
  readonly warnings: readonly DocumentExtractionWarning[];
  readonly droppedLines: readonly number[];
  readonly fields: readonly StoredField[];
}

/**
 * Builds what the routes answer from what is stored: the fields with their
 * review blocks, and the reasons the decided values cleared. One place, so the
 * read route and every decision answer in the same shape.
 */
export class ReviewProjection {
  constructor(
    private readonly review = new FieldReview(),
    private readonly checks = new DecidedChecks(),
  ) {}

  fields(
    document: ReviewedDocument,
    extraction: ReviewedExtraction,
    modelRead: DocumentModelRead | null = null,
    classification: DocumentClassification | null = null,
  ): DocumentFields {
    const cleared = this.checks.cleared(
      extraction.fields,
      extraction.droppedLines,
      extraction.readAs,
    );
    const dropped = new Set(extraction.droppedLines);
    const lines = new Set<number>();
    for (let line = 0; line < extraction.lineCount; line++) lines.add(line);
    for (const field of extraction.fields) {
      if (field.lineIndex !== null) lines.add(field.lineIndex);
    }
    return {
      documentId: document.id,
      status: document.status,
      documentVersion: document.version,
      confirmedAt: document.confirmedAt?.toISOString() ?? null,
      confirmedById: document.confirmedById,
      lineStates: [...lines]
        .sort((a, b) => a - b)
        .map((lineIndex) => ({ lineIndex, dropped: dropped.has(lineIndex) })),
      reader: {
        mock: extraction.mock,
        model: extraction.model,
        promptVersion: extraction.promptVersion,
        readAt: extraction.createdAt.toISOString(),
      },
      lines: extraction.lineCount,
      warnings: [...extraction.warnings],
      fields: extraction.fields.map((field) =>
        this.fieldOf(field, cleared.get(field.id) ?? []),
      ),
      modelRead,
      classification,
      orderNo: document.orderNo,
    };
  }

  /** The fields that have a cleared reason, as a decision answers it. */
  clearedList(extraction: ReviewedExtraction): DocumentCleared[] {
    const cleared = this.checks.cleared(
      extraction.fields,
      extraction.droppedLines,
      extraction.readAs,
    );
    return [...cleared].map(([fieldId, reasons]) => ({
      fieldId,
      reasons: [...reasons],
    }));
  }

  fieldOf(
    field: StoredField,
    cleared: readonly DocumentFieldReason[],
  ): DocumentFoundField {
    const { reviewStatus, finalValue, reviewedAt, fieldVersion } = field;
    // Picked, not spread: what the reader found goes out as it is, and the
    // columns of a decision are not part of it.
    return {
      id: field.id,
      key: field.key,
      group: field.group,
      lineIndex: field.lineIndex,
      required: field.required,
      value: field.value,
      printed: field.printed,
      claimed: field.claimed,
      evidence: field.evidence,
      segmentIds: field.segmentIds,
      page: field.page,
      box: field.box,
      confidence: field.confidence,
      uncertain: field.uncertain,
      reasons: field.reasons,
      review: {
        status: reviewStatus,
        finalValue,
        reviewedAt: reviewedAt?.toISOString() ?? null,
        fieldVersion,
        mustBeTyped: this.review.mustBeTyped(field),
        clearedReasons: [...cleared],
      },
    };
  }
}
