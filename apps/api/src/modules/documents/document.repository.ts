import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  DOCUMENT_EXTRACTION_WARNINGS,
  documentDeleteReasonSchema,
  documentFoundFieldSchema,
  isUncertain,
  documentFieldKeySchema,
  DOCUMENT_FIELD_SETS,
  readableDocumentTypeSchema,
  documentReasonSchema,
  documentSegmentSchema,
  DOCUMENT_RETRIES_MAX,
  DOCUMENT_UNFINISHED_STATUSES,
  type ClassifiedDocumentType,
  type DocumentCounts,
  type DocumentDeleteReason,
  type DocumentExtractionWarning,
  type DocumentReason,
  type DocumentPageReader,
  type DocumentFieldKey,
  type DocumentReviewStatus,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { z } from "zod";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import type {
  Document as DocumentRow,
  DocumentClassification as ClassificationRow,
} from "../../generated/prisma/client.js";
import { classificationOf } from "./document-classification.repository.js";
import type {
  DocumentListRecord,
  DocumentRecord,
  NewClassification,
  NewDocument,
} from "./document-types.js";
import { ERASABLE_STATUSES } from "./domain/document-erasure.js";
import { canMove, sourcesOf } from "./domain/document-lifecycle.js";
import { groupOf } from "./domain/extraction/field-order.js";
import type { ExtractedField } from "./domain/extraction/po-extraction.js";
import type { StoredField } from "./domain/review/review-view.js";
import type { IndexedPage, Segment } from "./domain/text-layer.js";

/** The unique index said a second unfinished document of the same file and scope exists. */
export class DocumentAlreadyStoredError extends Error {
  constructor() {
    super("An unfinished document of this file already exists in this scope.");
    this.name = "DocumentAlreadyStoredError";
  }
}

/** What every read of a document loads besides its columns: the model pages read, the type row and whether fields are stored. */
const RECORD_INCLUDE = {
  _count: { select: { pages: { where: { readBy: "MODEL" } } } },
  classification: true,
  extraction: { select: { id: true, readAs: true } },
} as const;

interface LoadedRow extends DocumentRow {
  readonly _count: { readonly pages: number };
  readonly classification: ClassificationRow | null;
  readonly extraction: {
    readonly id: string;
    readonly readAs: string;
  } | null;
}

/**
 * The type an extraction was read as, read back leniently: a word that does not
 * parse reads as none, so it serves nothing and a decided readable type cannot
 * be confirmed. A lenient read never opens a door. The note is a fixed word.
 */
export function readAsOf(
  loaded: {
    readonly extraction: { readonly readAs: string } | null;
    readonly note: (message: string) => void;
  } | null,
): ReadableDocumentType | null {
  const stored = loaded?.extraction ?? null;
  if (stored === null) return null;
  const parsed = readableDocumentTypeSchema.safeParse(stored.readAs);
  if (parsed.success) return parsed.data;
  loaded?.note(
    "The stored type of an extraction did not parse, so its fields serve nothing.",
  );
  return null;
}

function toRecord(
  row: DocumentRow,
  visionPagesRead = 0,
  loaded: {
    readonly classification: ClassificationRow | null;
    readonly extraction: {
      readonly id: string;
      readonly readAs: string;
    } | null;
    readonly note: (message: string) => void;
  } | null = null,
): DocumentRecord {
  const counts =
    row.pageCount !== null &&
    row.segmentCount !== null &&
    row.charCount !== null &&
    row.hiddenCount !== null
      ? {
          pages: row.pageCount,
          segments: row.segmentCount,
          characters: row.charCount,
          hidden: row.hiddenCount,
        }
      : null;
  return {
    id: row.id,
    fileName: row.fileName,
    byteSize: row.byteSize,
    sha256: row.sha256,
    objectKey: row.objectKey,
    status: row.status,
    attested: row.attested,
    attestedById: row.attestedById,
    uploadedById: row.uploadedById,
    sessionFamilyId: row.sessionFamilyId,
    dedupeScope: row.dedupeScope,
    createdAt: row.createdAt,
    version: row.version,
    // The column is free text; a value that is not a known code reads as none rather than reaching a response.
    reasonCode: documentReasonSchema.safeParse(row.reasonCode).data ?? null,
    traceId: row.traceId,
    runNo: row.runNo,
    retryCount: row.retryCount,
    readStartedAt: row.readStartedAt,
    readFinishedAt: row.readFinishedAt,
    fieldsStartedAt: row.fieldsStartedAt,
    fieldsFinishedAt: row.fieldsFinishedAt,
    counts,
    objectDeletedAt: row.objectDeletedAt,
    visionQueuedAt: row.visionQueuedAt,
    visionStartedAt: row.visionStartedAt,
    visionFinishedAt: row.visionFinishedAt,
    visionPages: row.visionPages,
    visionPagesRead,
    updatedAt: row.updatedAt,
    confirmedAt: row.confirmedAt,
    confirmedById: row.confirmedById,
    orderNo: row.orderNo,
    deletedAt: row.deletedAt,
    deletedById: row.deletedById,
    // The column is free text, held by a CHECK; anything else reads as none.
    deleteReasonCode:
      documentDeleteReasonSchema.safeParse(row.deleteReasonCode).data ?? null,
    classification:
      loaded === null
        ? null
        : classificationOf(loaded.classification, loaded.note),
    readAs: readAsOf(loaded),
  };
}

function keyOfSet(keys: ReadonlySet<string>, key: string): DocumentFieldKey {
  if (!keys.has(key)) throw new RangeError("A stored key is not in its set.");
  return documentFieldKeySchema.parse(key);
}

/** The segments column as it is read back: checked, because a JSON column is a boundary. */
const storedSegmentSchema = documentSegmentSchema.extend({ text: z.string() });

/** One page of a read document, with the text of its segments. */
export interface StoredPage {
  readonly pageNo: number;
  /** Who read its words: the PDF text layer, or a vision model looking at a picture. */
  readonly readBy: DocumentPageReader;
  readonly readModel: string | null;
  readonly readPromptVersion: string | null;
  /** Lines the model returned that could not be placed on the page. */
  readonly linesLeftOut: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly rotation: number;
  readonly characters: number;
  readonly segments: readonly Segment[];
}

/**
 * How a run of the read job ended without a result. It carries no counts: a
 * read that finds text ends through `endReading`, and nothing that ends a run
 * may clear the counts of stored pages.
 */
export interface RunEnd {
  readonly status: "UNSUPPORTED" | "REFUSED" | "FAILED" | "BLOCKED_BY_POLICY";
  readonly reasonCode: DocumentReason | null;
  /** Kept on the row, so that the person can quote it and find the audit row of this run. */
  readonly traceId: string;
  readonly now: Date;
}

/** How the fields of a document ended: NEEDS_REVIEW with no reason, or one of the stops with its code. */
export interface FieldsEnd {
  readonly status:
    "NEEDS_REVIEW" | "UNSUPPORTED" | "BLOCKED_BY_POLICY" | "FAILED";
  readonly reasonCode: DocumentReason | null;
  readonly traceId: string;
  readonly now: Date;
}

/** What one extraction is made of: who read, and the fields in review order. */
export interface NewExtraction {
  /** The type whose reader read these fields. */
  readonly readAs: ReadableDocumentType;
  readonly runNo: number;
  readonly mock: boolean;
  readonly model: string;
  readonly promptVersion: string;
  readonly lineCount: number;
  readonly warnings: readonly DocumentExtractionWarning[];
  readonly fields: readonly ExtractedField[];
}

/** An extraction as it is read back. The fields are in review order. */
export interface StoredExtraction {
  readonly readAs: ReadableDocumentType;
  readonly runNo: number;
  readonly mock: boolean;
  readonly model: string;
  readonly promptVersion: string;
  readonly lineCount: number;
  readonly warnings: readonly DocumentExtractionWarning[];
  readonly createdAt: Date;
  /** Lines a person marked "Not a line", from 0, ascending. */
  readonly droppedLines: readonly number[];
  readonly fields: readonly StoredField[];
}

/** What a decision writes to one field. */
export interface FieldDecisionWrite {
  readonly status: DocumentReviewStatus;
  readonly finalValue: string | null;
  readonly reviewedById: string | null;
  readonly reviewedAt: Date | null;
}

/** A row a sweep looks at: its id and the run it is on. */
export interface SweepRow {
  readonly id: string;
  readonly runNo: number;
}

/** A claimed vision run: when it started and how many pages it reads (null before the count is known). */
export interface VisionClaimedRow extends SweepRow {
  readonly visionStartedAt: Date | null;
  readonly visionPages: number | null;
}

/**
 * The only place the Document table is read or written. Every time is an
 * argument, so a test passes one fixed moment.
 */
@Injectable()
export class DocumentRepository {
  private readonly logger = new Logger(DocumentRepository.name);

  constructor(@Inject(Database) private readonly database: Database) {}

  private recordOf(row: LoadedRow): DocumentRecord {
    return toRecord(row, row._count.pages, {
      classification: row.classification,
      extraction: row.extraction,
      note: (message) => {
        this.logger.warn(message);
      },
    });
  }

  /**
   * Locks the person's User row until the transaction ends, so one person's
   * uploads take turns and the limits are checked on the truth. Call it inside
   * a transaction.
   */
  async lockUploader(userId: string): Promise<void> {
    await this.database.client
      .$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
  }

  async findById(id: string): Promise<DocumentRecord | null> {
    const row = await this.database.client.document.findUnique({
      where: { id },
      include: RECORD_INCLUDE,
    });
    return row ? this.recordOf(row) : null;
  }

  /** The unfinished document of this exact file in this scope, if any. At most one: the index holds it. */
  async findUnfinishedByHash(
    sha256: string,
    dedupeScope: string,
  ): Promise<DocumentRecord | null> {
    const row = await this.database.client.document.findFirst({
      where: {
        sha256,
        dedupeScope,
        status: { in: [...DOCUMENT_UNFINISHED_STATUSES] },
      },
      include: RECORD_INCLUDE,
    });
    return row ? this.recordOf(row) : null;
  }

  /**
   * Stored uploads of a scope since a moment (rows created strictly after it),
   * whatever became of them.
   */
  countSince(dedupeScope: string, since: Date): Promise<number> {
    return this.database.client.document.count({
      where: { dedupeScope, createdAt: { gt: since } },
    });
  }

  /**
   * When the oldest upload that still counts was made: the moment a full
   * window starts to open. Null when the scope has none in the window.
   */
  async oldestSince(dedupeScope: string, since: Date): Promise<Date | null> {
    const row = await this.database.client.document.findFirst({
      where: { dedupeScope, createdAt: { gt: since } },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  /**
   * The most recent uploads of one scope, newest first, never a tombstone and
   * never more than `limit` (at most 50). The `(dedupeScope, createdAt)` index
   * serves it: the scope is the whole of "a person's own", so nothing else
   * narrows the rows before the cut.
   */
  async recentInScope(
    dedupeScope: string,
    limit: number,
  ): Promise<DocumentRecord[]> {
    const rows = await this.database.client.document.findMany({
      where: { dedupeScope, status: { not: "DELETED" } },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 50),
      include: RECORD_INCLUDE,
    });
    return rows.map((row) => this.recordOf(row));
  }

  /**
   * One page of a scope's uploads in the given statuses, newest first, and how
   * many there are in all. The (dedupeScope, createdAt) index serves the scope
   * and the createdAt order only; the status filter and the id, which breaks a tie of two uploads in one millisecond, so a
   * page never repeats or skips a row. Six columns, no join, no content.
   */
  async pageInScope(
    dedupeScope: string,
    statuses: readonly DocumentRecord["status"][],
    page: { readonly page: number; readonly pageSize: number },
  ): Promise<{
    readonly rows: readonly DocumentListRecord[];
    readonly total: number;
  }> {
    // One where for both statements, so the total cannot disagree with the rows.
    const where = { dedupeScope, status: { in: [...statuses] } };
    const [rows, total] = await Promise.all([
      this.database.client.document.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
        select: {
          id: true,
          fileName: true,
          byteSize: true,
          objectKey: true,
          status: true,
          createdAt: true,
        },
      }),
      this.database.client.document.count({ where }),
    ]);
    return { rows, total };
  }

  /** Throws DocumentAlreadyStoredError when the partial unique index refuses the row. */
  async insert(document: NewDocument): Promise<DocumentRecord> {
    try {
      const row = await this.database.client.document.create({
        data: {
          fileName: document.fileName,
          byteSize: document.byteSize,
          sha256: document.sha256,
          objectKey: document.objectKey,
          attested: document.attested,
          attestedById: document.attestedById,
          uploadedById: document.uploadedById,
          sessionFamilyId: document.sessionFamilyId,
          dedupeScope: document.dedupeScope,
          createdAt: document.createdAt,
        },
      });
      return toRecord(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new DocumentAlreadyStoredError();
      }
      throw error;
    }
  }

  // ---- Reading the text (P-18, step 2) --------------------------------------

  /**
   * Takes a run of the read job: the row must be on this run and still UPLOADED
   * (or READING, for a job delivered twice). Null when the row has moved on, so
   * a job of an older run, or a duplicate, does nothing.
   */
  async claimRun(
    id: string,
    runNo: number,
    now: Date,
  ): Promise<DocumentRecord | null> {
    const claimed = await this.database.client.document.updateMany({
      where: { id, runNo, status: { in: [...sourcesOf("READING")] } },
      data: { status: "READING", readStartedAt: now, readFinishedAt: null },
    });
    return claimed.count === 1 ? this.findById(id) : null;
  }

  /**
   * Ends a run of the read job: moves the row to its end status and keeps the
   * reason. False when the row is no longer on this run in a status that may
   * move there, and nothing was written.
   */
  async endRun(id: string, runNo: number, end: RunEnd): Promise<boolean> {
    const done = await this.database.client.document.updateMany({
      where: {
        id,
        runNo,
        // Only a row in the read's own statuses: a late read must never end a row the fields job has.
        status: {
          in: sourcesOf(end.status).filter(
            (from) => from === "UPLOADED" || from === "READING",
          ),
        },
      },
      data: {
        status: end.status,
        reasonCode: end.reasonCode,
        traceId: end.traceId,
        readFinishedAt: end.now,
      },
    });
    return done.count === 1;
  }

  /**
   * The end of a reading: READING to EXTRACTING, with the counts of what was
   * read. A method of its own, from READING only, so that a late read can never
   * revive a row the sweep has failed. False when the row is not on this run
   * and READING, and nothing was written.
   */
  async endReading(
    id: string,
    runNo: number,
    end: { counts: DocumentCounts; traceId: string; now: Date },
  ): Promise<boolean> {
    const done = await this.database.client.document.updateMany({
      where: { id, runNo, status: "READING" },
      data: {
        status: "EXTRACTING",
        reasonCode: null,
        traceId: end.traceId,
        readFinishedAt: end.now,
        pageCount: end.counts.pages,
        segmentCount: end.counts.segments,
        charCount: end.counts.characters,
        hiddenCount: end.counts.hidden,
        fieldsStartedAt: null,
        fieldsFinishedAt: null,
      },
    });
    return done.count === 1;
  }

  async insertPages(
    documentId: string,
    pages: readonly IndexedPage[],
  ): Promise<void> {
    await this.database.client.documentPage.createMany({
      data: pages.map((page) => ({
        documentId,
        pageNo: page.pageNo,
        widthPt: page.widthPt,
        heightPt: page.heightPt,
        rotation: page.rotation,
        charCount: page.characters,
        segments: page.segments.map((segment) => ({
          ...segment,
          box: [...segment.box],
          flags: segment.flags.map((flag) => ({ ...flag })),
        })),
      })),
    });
  }

  async pagesOf(documentId: string): Promise<StoredPage[]> {
    const rows = await this.database.client.documentPage.findMany({
      where: { documentId },
      orderBy: { pageNo: "asc" },
    });
    return rows.map((row) => ({
      pageNo: row.pageNo,
      widthPt: row.widthPt,
      heightPt: row.heightPt,
      rotation: row.rotation,
      characters: row.charCount,
      readBy: row.readBy,
      readModel: row.readModel,
      readPromptVersion: row.readPromptVersion,
      linesLeftOut: row.linesLeftOut,
      segments: z.array(storedSegmentSchema).parse(row.segments),
    }));
  }

  /** Rows still UPLOADED whose last change is older than a moment: their job was lost. */
  async uploadedSince(before: Date, limit: number): Promise<SweepRow[]> {
    return this.database.client.document.findMany({
      where: { status: "UPLOADED", updatedAt: { lt: before } },
      orderBy: { updatedAt: "asc" },
      take: limit,
      select: { id: true, runNo: true },
    });
  }

  /** Rows still READING since before a moment: the process that read them is gone. */
  async readingSince(before: Date, limit: number): Promise<SweepRow[]> {
    return this.database.client.document.findMany({
      where: {
        status: "READING",
        readStartedAt: { lt: before },
        // A vision run is swept by its own limit: it can outlast a read.
        visionQueuedAt: null,
      },
      orderBy: { readStartedAt: "asc" },
      take: limit,
      select: { id: true, runNo: true },
    });
  }

  /** Refused rows whose object is still stored: the deletion did not succeed. */
  refusedWithObject(
    limit: number,
  ): Promise<{ id: string; objectKey: string }[]> {
    return this.database.client.document.findMany({
      where: { status: "REFUSED", objectDeletedAt: null },
      orderBy: { updatedAt: "asc" },
      take: limit,
      select: { id: true, objectKey: true },
    });
  }

  /** True when this call marked the file as gone, false when it was marked already. */
  async markObjectDeleted(id: string, now: Date): Promise<boolean> {
    const marked = await this.database.client.document.updateMany({
      where: { id, objectDeletedAt: null },
      data: { objectDeletedAt: now },
    });
    return marked.count === 1;
  }

  /** Gives a lost UPLOADED row a new run number, so that a new job id is free. Null when the row moved. */
  async bumpRun(id: string, runNo: number): Promise<number | null> {
    const bumped = await this.database.client.document.updateMany({
      where: { id, runNo, status: "UPLOADED" },
      data: { runNo: { increment: 1 } },
    });
    return bumped.count === 1 ? runNo + 1 : null;
  }

  /**
   * Starts a new run of a FAILED document: back to UPLOADED with a new run
   * number and one more retry used. Null when it is not failed, or has used
   * its retries. Throws DocumentAlreadyStoredError when the same file is
   * already unfinished in the same scope (the partial unique index).
   */
  async restart(id: string): Promise<DocumentRecord | null> {
    try {
      const restarted = await this.database.client.document.updateMany({
        where: {
          id,
          status: { in: [...sourcesOf("UPLOADED")] },
          retryCount: { lt: DOCUMENT_RETRIES_MAX },
          // Reading again is for a document whose pages are not stored. One
          // whose pages are stored has its fields read again (restartFields).
          pageCount: null,
        },
        data: {
          status: "UPLOADED",
          runNo: { increment: 1 },
          retryCount: { increment: 1 },
          reasonCode: null,
          traceId: null,
          readStartedAt: null,
          readFinishedAt: null,
          // Pages already stored by a vision run stay, so a retry pays only for the rest.
          visionQueuedAt: null,
          visionStartedAt: null,
          visionFinishedAt: null,
          visionPages: null,
        },
      });
      return await (restarted.count === 1 ? this.findById(id) : null);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new DocumentAlreadyStoredError();
      }
      throw error;
    }
  }
  // ---- Reading the fields (P-18, step 5) ------------------------------------

  /**
   * Claims the fields of a run: one conditional update sets the start time
   * where the run matches, the row is EXTRACTING and nothing has claimed it. Null
   * when no row moved, so a job delivered twice calls the model once.
   */
  async claimFields(
    id: string,
    runNo: number,
    now: Date,
  ): Promise<DocumentRecord | null> {
    const claimed = await this.database.client.document.updateMany({
      where: { id, runNo, status: "EXTRACTING", fieldsStartedAt: null },
      data: { fieldsStartedAt: now },
    });
    return claimed.count === 1 ? this.findById(id) : null;
  }

  /**
   * Ends the fields of a run. False when the row is no longer on this run and
   * EXTRACTING (the sweep failed it, or a retry began another run), and nothing
   * was written.
   */
  async endFields(id: string, runNo: number, end: FieldsEnd): Promise<boolean> {
    const done = await this.database.client.document.updateMany({
      where: {
        id,
        runNo,
        status: {
          in: [...sourcesOf(end.status)].filter((s) => s === "EXTRACTING"),
        },
      },
      data: {
        status: end.status,
        reasonCode: end.reasonCode,
        traceId: end.traceId,
        fieldsFinishedAt: end.now,
      },
    });
    return done.count === 1;
  }

  /** Writes an extraction and its fields. Call it in the transaction that moves the row to NEEDS_REVIEW. */
  async insertExtraction(
    documentId: string,
    extraction: NewExtraction,
  ): Promise<void> {
    await this.database.client.documentExtraction.create({
      data: {
        documentId,
        readAs: extraction.readAs,
        runNo: extraction.runNo,
        mock: extraction.mock,
        model: extraction.model,
        promptVersion: extraction.promptVersion,
        lineCount: extraction.lineCount,
        warnings: [...extraction.warnings],
        fields: {
          create: extraction.fields.map((field, position) => ({
            fieldId: field.id,
            key: field.key,
            lineIndex: field.lineIndex,
            position,
            required: field.required,
            value: field.value,
            printed: field.printed,
            claimed: field.claimed,
            evidence: field.evidence,
            segmentIds: [...field.segmentIds],
            page: field.page,
            box: field.box === null ? Prisma.DbNull : [...field.box],
            confidence: field.confidence,
            reasons: [...field.reasons],
          })),
        },
      },
    });
  }

  /** The stored extraction of a document, with its fields in review order. Null when none is stored. */
  async extractionOf(documentId: string): Promise<StoredExtraction | null> {
    const row = await this.database.client.documentExtraction.findUnique({
      where: { documentId },
      include: { fields: { orderBy: { position: "asc" } } },
    });
    if (row === null) return null;
    // A key is read by the set of the type the fields were read as: one outside
    // it throws, as a PO key outside the PO's list always did.
    const readAs = readableDocumentTypeSchema.parse(row.readAs);
    const keysOfSet: ReadonlySet<string> = new Set(
      DOCUMENT_FIELD_SETS[readAs].keys,
    );
    return {
      readAs,
      runNo: row.runNo,
      mock: row.mock,
      model: row.model,
      promptVersion: row.promptVersion,
      lineCount: row.lineCount,
      // A text array is a boundary too: read back through the shared list.
      warnings: z
        .array(z.enum(DOCUMENT_EXTRACTION_WARNINGS))
        .parse(row.warnings),
      createdAt: row.createdAt,
      droppedLines: [...row.droppedLines].sort((a, b) => a - b),
      fields: row.fields.map((field) => ({
        ...documentFoundFieldSchema.omit({ review: true }).parse({
          id: field.fieldId,
          key: field.key,
          group: groupOf(keyOfSet(keysOfSet, field.key)),
          lineIndex: field.lineIndex,
          required: field.required,
          value: field.value,
          printed: field.printed,
          claimed: field.claimed,
          evidence: field.evidence,
          segmentIds: field.segmentIds,
          page: field.page,
          box: field.box,
          confidence: field.confidence.toNumber(),
          uncertain: isUncertain(field.confidence.toNumber()),
          reasons: field.reasons,
        }),
        reviewStatus: field.reviewStatus,
        finalValue: field.finalValue,
        reviewedById: field.reviewedById,
        reviewedAt: field.reviewedAt,
        fieldVersion: field.fieldVersion,
      })),
    };
  }

  // ---- Deciding the fields (P-18, step 6) -----------------------------------

  /**
   * Takes the row's lock until the transaction ends and answers the row as it
   * is now. Every decision starts here: two decisions on one document take
   * turns, so a confirm can never read fields a reopen is changing. Call it
   * inside a transaction. Null when there is no such row.
   */
  async lock(id: string): Promise<DocumentRecord | null> {
    await this.database.client
      .$queryRaw`SELECT id FROM "Document" WHERE id = ${id}::uuid FOR UPDATE`;
    return this.findById(id);
  }

  /**
   * Writes a decision on one field, only if the field is still at the version
   * the person saw, and counts the version up. False when it is not, and
   * nothing was written.
   */
  async decideField(
    documentId: string,
    fieldId: string,
    seenVersion: number,
    write: FieldDecisionWrite,
  ): Promise<boolean> {
    const done = await this.database.client.documentField.updateMany({
      where: {
        extraction: { documentId },
        fieldId,
        fieldVersion: seenVersion,
      },
      data: {
        reviewStatus: write.status,
        finalValue: write.finalValue,
        reviewedById: write.reviewedById,
        reviewedAt: write.reviewedAt,
        fieldVersion: { increment: 1 },
      },
    });
    return done.count === 1;
  }

  /**
   * Confirms the given undecided fields as read: the final value is the value
   * read, the person and the time are the confirmer's. Only fields still
   * PENDING with a value are touched. Returns how many were.
   */
  async confirmAsRead(
    documentId: string,
    fieldIds: readonly string[],
    by: { readonly userId: string; readonly at: Date },
  ): Promise<number> {
    if (fieldIds.length === 0) return 0;
    return this.database.client.$executeRaw`
      UPDATE "DocumentField" AS f
      SET "reviewStatus" = 'CONFIRMED'::"DocumentFieldReview",
          "finalValue" = f."value",
          "reviewedById" = ${by.userId}::uuid,
          "reviewedAt" = ${by.at},
          "fieldVersion" = f."fieldVersion" + 1
      FROM "DocumentExtraction" AS e
      WHERE f."extractionId" = e."id"
        AND e."documentId" = ${documentId}::uuid
        AND f."fieldId" = ANY(${[...fieldIds]}::text[])
        AND f."reviewStatus" = 'PENDING'::"DocumentFieldReview"
        AND f."value" IS NOT NULL`;
  }

  /** Replaces the lines marked "Not a line". Call it under the document's lock. */
  async setDroppedLines(
    documentId: string,
    lines: readonly number[],
  ): Promise<void> {
    await this.database.client.documentExtraction.update({
      where: { documentId },
      data: { droppedLines: [...lines] },
    });
  }

  /** Counts the document's version up for a change to its fields or lines. Call it under the lock. */
  async bumpVersion(id: string): Promise<void> {
    await this.database.client.document.update({
      where: { id },
      data: { version: { increment: 1 } },
    });
  }

  /**
   * Moves a document between the two statuses a person's decision moves it
   * through, only if it is still in `from` and at the version they saw, and
   * counts the version up. `confirmed` is set with CONFIRMED and null with the
   * move back (the database holds that pair as a CHECK). False when the row
   * moved, and nothing was written. Throws DocumentAlreadyStoredError when
   * reopening hits the partial unique index: the same file was sent again
   * while this one rested on CONFIRMED.
   */
  async moveReview(
    id: string,
    move: { from: DocumentRecord["status"]; to: DocumentRecord["status"] },
    seenVersion: number,
    confirmed: { readonly userId: string; readonly at: Date } | null,
  ): Promise<boolean> {
    if (!canMove(move.from, move.to)) {
      throw new RangeError(
        `A document does not move from ${move.from} to ${move.to}.`,
      );
    }
    try {
      const done = await this.database.client.document.updateMany({
        where: { id, status: move.from, version: seenVersion },
        data: {
          status: move.to,
          version: { increment: 1 },
          confirmedAt: confirmed?.at ?? null,
          confirmedById: confirmed?.userId ?? null,
        },
      });
      return done.count === 1;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new DocumentAlreadyStoredError();
      }
      throw error;
    }
  }

  /**
   * Records the order made from a confirmed document, only while none is
   * recorded, and counts the version up (every write to the row does). Returns
   * the new version, or null when the document already has an order or is not
   * confirmed, and nothing was written. Call it under the lock.
   */
  async markOrdered(id: string, orderNo: string): Promise<number | null> {
    const done = await this.database.client.document.updateMany({
      where: { id, status: "CONFIRMED", orderNo: null },
      data: { orderNo, version: { increment: 1 } },
    });
    return done.count === 1 ? this.versionOf(id) : null;
  }

  /**
   * Clears the order of a document, only when it still names this order, and
   * counts the version up. Returns the new version, or null when it names
   * another order or none. Call it under the lock.
   */
  async clearOrder(id: string, orderNo: string): Promise<number | null> {
    const done = await this.database.client.document.updateMany({
      where: { id, orderNo },
      data: { orderNo: null, version: { increment: 1 } },
    });
    return done.count === 1 ? this.versionOf(id) : null;
  }

  private async versionOf(id: string): Promise<number> {
    const row = await this.database.client.document.findUniqueOrThrow({
      where: { id },
      select: { version: true },
    });
    return row.version;
  }

  /** Rows EXTRACTING that nobody claimed since before a moment: their job was lost. */
  async extractingUnclaimedSince(
    before: Date,
    limit: number,
  ): Promise<SweepRow[]> {
    return this.database.client.document.findMany({
      where: {
        status: "EXTRACTING",
        fieldsStartedAt: null,
        updatedAt: { lt: before },
      },
      orderBy: { updatedAt: "asc" },
      take: limit,
      select: { id: true, runNo: true },
    });
  }

  /** Rows EXTRACTING that were claimed before a moment: the process that read their fields is gone. */
  async extractingClaimedSince(
    before: Date,
    limit: number,
  ): Promise<SweepRow[]> {
    return this.database.client.document.findMany({
      where: { status: "EXTRACTING", fieldsStartedAt: { lt: before } },
      orderBy: { fieldsStartedAt: "asc" },
      take: limit,
      select: { id: true, runNo: true },
    });
  }

  /** Gives a lost EXTRACTING row a new run number, so that a new job id is free. Null when it was claimed or moved. */
  async bumpFieldsRun(id: string, runNo: number): Promise<number | null> {
    const bumped = await this.database.client.document.updateMany({
      where: { id, runNo, status: "EXTRACTING", fieldsStartedAt: null },
      data: { runNo: { increment: 1 } },
    });
    return bumped.count === 1 ? runNo + 1 : null;
  }

  /**
   * Starts a new run of the fields of a FAILED document whose pages are stored:
   * back to EXTRACTING with a new run number and one more retry used. The read
   * times and the counts are left alone. Null when it is not failed, has used
   * its retries or has no stored pages. Throws DocumentAlreadyStoredError when
   * the same file is already unfinished in the same scope.
   */
  async restartFields(id: string): Promise<DocumentRecord | null> {
    try {
      const restarted = await this.database.client.document.updateMany({
        where: {
          id,
          status: "FAILED",
          retryCount: { lt: DOCUMENT_RETRIES_MAX },
          pageCount: { not: null },
        },
        data: {
          status: "EXTRACTING",
          runNo: { increment: 1 },
          retryCount: { increment: 1 },
          reasonCode: null,
          traceId: null,
          fieldsStartedAt: null,
          fieldsFinishedAt: null,
        },
      });
      return await (restarted.count === 1 ? this.findById(id) : null);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new DocumentAlreadyStoredError();
      }
      throw error;
    }
  }

  // ---- The type of a document (A-1, ADR 0095) ---------------------------------

  /**
   * Writes what reading the type found. Call it in the transaction that ends
   * the run or lets it go on, so a document never rests with a type half
   * stored. Only the reader's answer is written: a decision has its own method.
   */
  async insertClassification(
    documentId: string,
    classification: NewClassification,
  ): Promise<void> {
    const data = {
      runNo: classification.runNo,
      mock: classification.mock,
      model: classification.model,
      promptVersion: classification.promptVersion,
      type: classification.type,
      certainty: classification.certainty,
      confidence: classification.confidence,
      reasons: [...classification.reasons],
      evidence: classification.evidence,
      segmentIds: [...classification.segmentIds],
      page: classification.page,
      box:
        classification.box === null ? Prisma.DbNull : [...classification.box],
    };
    // An upsert: a row that no longer parses reads as no type, and it must be
    // replaced, not collide with the unique key on every retry.
    await this.database.client.documentClassification.upsert({
      where: { documentId },
      create: { documentId, ...data },
      update: {
        ...data,
        decidedType: null,
        decidedById: null,
        decidedAt: null,
      },
    });
  }

  /**
   * Writes a person's decision beside the reader's answer, which is never
   * touched. Call it under the row's lock. False when there is no type row.
   */
  async decideType(
    documentId: string,
    decision: {
      readonly type: ClassifiedDocumentType;
      readonly userId: string;
      readonly at: Date;
    },
  ): Promise<boolean> {
    const done = await this.database.client.documentClassification.updateMany({
      where: { documentId },
      data: {
        decidedType: decision.type,
        decidedById: decision.userId,
        decidedAt: decision.at,
      },
    });
    return done.count === 1;
  }

  /**
   * A person decided that a document is a type that is read now, and its
   * fields were never read: NEEDS_REVIEW back to EXTRACTING, with a new run and the field
   * times cleared, only if the row is still at the version they saw. The run
   * and the version go up by one. Null when the row moved.
   */
  async startFieldsForType(
    id: string,
    seenVersion: number,
  ): Promise<DocumentRecord | null> {
    const started = await this.database.client.document.updateMany({
      where: {
        id,
        // Built from the lifecycle table, so the move is allowed in one place.
        status: {
          in: [...sourcesOf("EXTRACTING")].filter((s) => s === "NEEDS_REVIEW"),
        },
        version: seenVersion,
      },
      data: {
        status: "EXTRACTING",
        runNo: { increment: 1 },
        version: { increment: 1 },
        reasonCode: null,
        traceId: null,
        fieldsStartedAt: null,
        fieldsFinishedAt: null,
      },
    });
    return started.count === 1 ? this.findById(id) : null;
  }

  // ---- Reading pictures with a model (ADR 0085) -------------------------------

  /**
   * Marks the run as a vision run: the read found pictures to show a model.
   * After this the sweep no longer treats the READING row as a lost read. A
   * run that is already claimed is left as it is, so a second delivery of the
   * read job cannot reset a claim. False when the row is not on this run.
   */
  async queueVision(
    id: string,
    runNo: number,
    pages: number,
    now: Date,
  ): Promise<boolean> {
    const done = await this.database.client.document.updateMany({
      where: { id, runNo, status: "READING", visionStartedAt: null },
      data: { visionQueuedAt: now, visionPages: pages },
    });
    return done.count === 1;
  }

  /**
   * Claims the vision run: one conditional update sets the start time where
   * the run matches, the row is READING, queued and not yet claimed. Null when
   * no row moved, so a job delivered twice calls the model once.
   */
  async claimVision(
    id: string,
    runNo: number,
    now: Date,
  ): Promise<DocumentRecord | null> {
    const claimed = await this.database.client.document.updateMany({
      where: {
        id,
        runNo,
        status: "READING",
        visionQueuedAt: { not: null },
        visionStartedAt: null,
      },
      data: { visionStartedAt: now },
    });
    return claimed.count === 1 ? this.findById(id) : null;
  }

  /**
   * Stores one page read by a model. Call it inside the transaction that
   * checked the row with `lock`: the page is written only for the run that
   * holds the claim.
   */
  async insertModelPage(
    documentId: string,
    page: IndexedPage,
    read: { model: string; promptVersion: string; linesLeftOut: number },
  ): Promise<void> {
    await this.database.client.documentPage.create({
      data: {
        documentId,
        pageNo: page.pageNo,
        widthPt: page.widthPt,
        heightPt: page.heightPt,
        rotation: page.rotation,
        charCount: page.characters,
        readBy: "MODEL",
        readModel: read.model,
        readPromptVersion: read.promptVersion,
        linesLeftOut: read.linesLeftOut,
        segments: page.segments.map((segment) => ({
          ...segment,
          box: [...segment.box],
          flags: segment.flags.map((flag) => ({ ...flag })),
        })),
      },
    });
  }

  /**
   * The end of a vision run: READING to EXTRACTING with the counts of every
   * page. From READING and a claimed run only, so a late run can never revive
   * a row the sweep has failed. False when the row moved, and nothing was written.
   */
  async endVision(
    id: string,
    runNo: number,
    end: { counts: DocumentCounts; traceId: string; now: Date },
  ): Promise<boolean> {
    const done = await this.database.client.document.updateMany({
      where: { id, runNo, status: "READING", visionStartedAt: { not: null } },
      data: {
        status: "EXTRACTING",
        reasonCode: null,
        traceId: end.traceId,
        readFinishedAt: end.now,
        visionFinishedAt: end.now,
        pageCount: end.counts.pages,
        segmentCount: end.counts.segments,
        charCount: end.counts.characters,
        hiddenCount: end.counts.hidden,
        fieldsStartedAt: null,
        fieldsFinishedAt: null,
      },
    });
    return done.count === 1;
  }

  /** READING vision runs that no job claimed since before a moment: their job was lost. */
  visionUnclaimedSince(before: Date, limit: number): Promise<SweepRow[]> {
    return this.database.client.document.findMany({
      where: {
        status: "READING",
        visionQueuedAt: { lt: before },
        visionStartedAt: null,
      },
      orderBy: { visionQueuedAt: "asc" },
      take: limit,
      select: { id: true, runNo: true },
    });
  }

  /**
   * READING vision runs claimed before a moment: the process that read the pictures is gone.
   * Each row carries its own page count and start, so the caller can apply the limit of its size.
   */
  visionClaimedSince(before: Date, limit: number): Promise<VisionClaimedRow[]> {
    return this.database.client.document.findMany({
      where: { status: "READING", visionStartedAt: { lt: before } },
      orderBy: { visionStartedAt: "asc" },
      take: limit,
      select: {
        id: true,
        runNo: true,
        visionStartedAt: true,
        visionPages: true,
      },
    });
  }

  /** Gives a lost vision run a new run number, so that a new job id is free. Null when it was claimed or moved. */
  async bumpVisionRun(
    id: string,
    runNo: number,
    now: Date,
  ): Promise<number | null> {
    const bumped = await this.database.client.document.updateMany({
      where: {
        id,
        runNo,
        status: "READING",
        visionQueuedAt: { not: null },
        visionStartedAt: null,
      },
      data: { runNo: { increment: 1 }, visionQueuedAt: now },
    });
    return bumped.count === 1 ? runNo + 1 : null;
  }
  // ---- Deleting an upload, and retention (ADR 0090) ---------------------------

  /** How many pages, fields and type rows (0 or 1) are stored for a document, for the audit row of its deletion. */
  async contentCountsOf(
    documentId: string,
  ): Promise<{ pages: number; fields: number; classified: number }> {
    const [pages, fields, classified] = await Promise.all([
      this.database.client.documentPage.count({ where: { documentId } }),
      this.database.client.documentField.count({
        where: { extraction: { documentId } },
      }),
      this.database.client.documentClassification.count({
        where: { documentId },
      }),
    ]);
    return { pages, fields, classified };
  }

  /**
   * Removes the pages, the extraction and its fields, the type row and who it asks to be paid, and
   * turns the row into a tombstone: no file name and no counts, a new run and version so that a late
   * job finds the row has moved, the time, the person (null for retention) and
   * the reason. Call it inside the transaction that holds the row's lock. False
   * when the row is not in a status a delete moves away from, and the content
   * rows are then left alone too (the caller throws, so nothing is half done).
   */
  async eraseContent(
    id: string,
    erase: {
      readonly now: Date;
      readonly reason: DocumentDeleteReason;
      readonly deletedById: string | null;
    },
  ): Promise<boolean> {
    const moved = await this.database.client.document.updateMany({
      where: { id, status: { in: [...ERASABLE_STATUSES] } },
      data: {
        status: "DELETED",
        // A blank, not a null: the column is required, and nothing shows a blank name.
        fileName: "",
        version: { increment: 1 },
        runNo: { increment: 1 },
        reasonCode: null,
        pageCount: null,
        segmentCount: null,
        charCount: null,
        hiddenCount: null,
        visionQueuedAt: null,
        visionStartedAt: null,
        visionFinishedAt: null,
        visionPages: null,
        deletedAt: erase.now,
        deletedById: erase.deletedById,
        deleteReasonCode: erase.reason,
      },
    });
    if (moved.count !== 1) return false;
    // The fields go with their extraction (the foreign key cascades).
    await this.database.client.documentExtraction.deleteMany({
      where: { documentId: id },
    });
    await this.database.client.documentClassification.deleteMany({
      where: { documentId: id },
    });
    await this.database.client.documentPayee.deleteMany({
      where: { documentId: id },
    });
    await this.database.client.documentPage.deleteMany({
      where: { documentId: id },
    });
    return true;
  }

  /**
   * Uploads that are not confirmed and were stored before the cutoff of their
   * kind, oldest first. A null cutoff switches that kind off.
   */
  async expiredForRetention(
    cutoffs: {
      readonly attestedBefore: Date | null;
      readonly notAttestedBefore: Date | null;
    },
    limit: number,
  ): Promise<{ id: string }[]> {
    const due: Prisma.DocumentWhereInput[] = [];
    if (cutoffs.attestedBefore !== null) {
      due.push({ attested: true, createdAt: { lt: cutoffs.attestedBefore } });
    }
    if (cutoffs.notAttestedBefore !== null) {
      due.push({
        attested: false,
        createdAt: { lt: cutoffs.notAttestedBefore },
      });
    }
    if (due.length === 0) return [];
    return this.database.client.document.findMany({
      where: { status: { in: [...ERASABLE_STATUSES] }, OR: due },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    });
  }

  /** Deleted uploads whose stored file is still there: its deletion did not succeed, and is tried again. */
  deletedWithObject(
    limit: number,
  ): Promise<{ id: string; objectKey: string; runNo: number }[]> {
    return this.database.client.document.findMany({
      where: { status: "DELETED", objectDeletedAt: null },
      orderBy: { deletedAt: "asc" },
      take: limit,
      select: { id: true, objectKey: true, runNo: true },
    });
  }

  /**
   * Removes tombstones whose file is gone and that the upload limits no longer
   * count (stored at or before `limitsLookBackStart`). Returns how many went.
   */
  async removeTombstones(
    limitsLookBackStart: Date,
    limit: number,
  ): Promise<number> {
    const rows = await this.database.client.document.findMany({
      where: {
        status: "DELETED",
        objectDeletedAt: { not: null },
        createdAt: { lte: limitsLookBackStart },
      },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    });
    if (rows.length === 0) return 0;
    const removed = await this.database.client.document.deleteMany({
      where: {
        id: { in: rows.map((row) => row.id) },
        status: "DELETED",
        objectDeletedAt: { not: null },
      },
    });
    return removed.count;
  }
}
