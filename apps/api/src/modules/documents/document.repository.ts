import { Inject, Injectable } from "@nestjs/common";
import {
  documentReasonSchema,
  documentSegmentSchema,
  DOCUMENT_RETRIES_MAX,
  DOCUMENT_UNFINISHED_STATUSES,
  type DocumentCounts,
  type DocumentReason,
} from "@orderpilot/shared";
import { z } from "zod";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { Document as DocumentRow } from "../../generated/prisma/client.js";
import type { DocumentRecord, NewDocument } from "./document-types.js";
import { sourcesOf } from "./domain/document-lifecycle.js";
import type { IndexedPage, Segment } from "./domain/text-layer.js";

/** The unique index said a second unfinished document of the same file and scope exists. */
export class DocumentAlreadyStoredError extends Error {
  constructor() {
    super("An unfinished document of this file already exists in this scope.");
    this.name = "DocumentAlreadyStoredError";
  }
}

function toRecord(row: DocumentRow): DocumentRecord {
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
    counts,
    objectDeletedAt: row.objectDeletedAt,
    updatedAt: row.updatedAt,
  };
}

/** The segments column as it is read back: checked, because a JSON column is a boundary. */
const storedSegmentSchema = documentSegmentSchema.extend({ text: z.string() });

/** One page of a read document, with the text of its segments. */
export interface StoredPage {
  readonly pageNo: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly rotation: number;
  readonly characters: number;
  readonly segments: readonly Segment[];
}

/** How a run of the read job ended. READ carries its counts. */
export interface RunEnd {
  readonly status: "READ" | "UNSUPPORTED" | "REFUSED" | "FAILED";
  readonly reasonCode: DocumentReason | null;
  readonly counts: DocumentCounts | null;
  /** Kept on the row, so that the person can quote it and find the audit row of this run. */
  readonly traceId: string;
  readonly now: Date;
}

/** A row a sweep looks at: its id and the run it is on. */
export interface SweepRow {
  readonly id: string;
  readonly runNo: number;
}

/**
 * The only place the Document table is read or written. Every time is an
 * argument, so a test passes one fixed moment.
 */
@Injectable()
export class DocumentRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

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
    });
    return row ? toRecord(row) : null;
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
    });
    return row ? toRecord(row) : null;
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
   * Ends a run: moves the row to its end status and keeps the counts and the
   * reason. False when the row is no longer on this run in a status that may
   * move there, and nothing was written.
   */
  async endRun(id: string, runNo: number, end: RunEnd): Promise<boolean> {
    const done = await this.database.client.document.updateMany({
      where: { id, runNo, status: { in: [...sourcesOf(end.status)] } },
      data: {
        status: end.status,
        reasonCode: end.reasonCode,
        traceId: end.traceId,
        readFinishedAt: end.now,
        pageCount: end.counts?.pages ?? null,
        segmentCount: end.counts?.segments ?? null,
        charCount: end.counts?.characters ?? null,
        hiddenCount: end.counts?.hidden ?? null,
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
      where: { status: "READING", readStartedAt: { lt: before } },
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

  async markObjectDeleted(id: string, now: Date): Promise<void> {
    await this.database.client.document.updateMany({
      where: { id, objectDeletedAt: null },
      data: { objectDeletedAt: now },
    });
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
        },
        data: {
          status: "UPLOADED",
          runNo: { increment: 1 },
          retryCount: { increment: 1 },
          reasonCode: null,
          traceId: null,
          readStartedAt: null,
          readFinishedAt: null,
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
}
