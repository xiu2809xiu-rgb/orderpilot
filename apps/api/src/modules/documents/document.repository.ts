import { Inject, Injectable } from "@nestjs/common";
import { DOCUMENT_UNFINISHED_STATUSES } from "@orderpilot/shared";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { Document as DocumentRow } from "../../generated/prisma/client.js";
import type { DocumentRecord, NewDocument } from "./document-types.js";

/** The unique index said a second unfinished document of the same file and scope exists. */
export class DocumentAlreadyStoredError extends Error {
  constructor() {
    super("An unfinished document of this file already exists in this scope.");
    this.name = "DocumentAlreadyStoredError";
  }
}

function toRecord(row: DocumentRow): DocumentRecord {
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
  };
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
}
