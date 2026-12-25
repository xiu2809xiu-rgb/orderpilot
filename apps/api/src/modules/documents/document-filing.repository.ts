import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { DocumentFilingRecord } from "./domain/document-filing-record.js";

/** The columns of a filing as plain values, so a stored row and a computed record compare by value. */
interface FilingShape {
  readonly docType: string | null;
  readonly typeDecided: boolean;
  readonly customerNo: string | null;
  readonly companyName: string | null;
  readonly poNo: string | null;
  readonly poKey: string | null;
  readonly documentNo: string | null;
  readonly documentNoKey: string | null;
  readonly documentDate: string | null;
  readonly amount: string | null;
  readonly currency: string | null;
  readonly valuesConfirmed: boolean;
  readonly storedById: string;
  readonly dedupeScope: string;
  readonly orderNo: string | null;
  readonly orderLinkKind: string | null;
  readonly searchText: string;
  readonly parts: readonly string[];
}

function shapeOf(record: DocumentFilingRecord): FilingShape {
  return {
    docType: record.docType,
    typeDecided: record.typeDecided,
    customerNo: record.customerNo,
    companyName: record.companyName,
    poNo: record.poNo,
    poKey: record.poKey,
    documentNo: record.documentNo,
    documentNoKey: record.documentNoKey,
    documentDate: record.documentDate,
    amount: record.amount,
    currency: record.currency,
    valuesConfirmed: record.valuesConfirmed,
    storedById: record.storedById,
    dedupeScope: record.dedupeScope,
    orderNo: record.orderNo,
    orderLinkKind: record.orderLinkKind,
    searchText: record.searchText,
    parts: record.parts.map((part) => `${part.partKey}\u0000${part.partNo}`),
  };
}

/**
 * The only place the two filing tables are read or written (P-92, ADR 0105),
 * and written only through the one writer, DocumentFilingService. It reads and
 * writes through `Database.client`, so inside a transaction every call is part
 * of it and a rollback takes the filing with the change that caused it.
 */
@Injectable()
export class DocumentFilingRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * Writes the filing and its parts. Does nothing when the stored row already
   * says the same, so a rebuild changes no row and `updatedAt` keeps meaning
   * "the facts changed". True when it wrote.
   */
  async save(record: DocumentFilingRecord): Promise<boolean> {
    const stored = await this.database.client.documentFiling.findUnique({
      where: { documentId: record.documentId },
      include: { parts: true },
    });
    const next = shapeOf(record);
    if (stored !== null && sameAs(stored, next)) return false;

    const columns = {
      docType: record.docType,
      typeDecided: record.typeDecided,
      customerNo: record.customerNo,
      companyName: record.companyName,
      poNo: record.poNo,
      poKey: record.poKey,
      documentNo: record.documentNo,
      documentNoKey: record.documentNoKey,
      // A date column: midnight UTC, so the calendar day never shifts with a time zone.
      documentDate:
        record.documentDate === null
          ? null
          : new Date(`${record.documentDate}T00:00:00.000Z`),
      amount: record.amount === null ? null : new Prisma.Decimal(record.amount),
      currency: record.currency,
      valuesConfirmed: record.valuesConfirmed,
      storedById: record.storedById,
      dedupeScope: record.dedupeScope,
      orderNo: record.orderNo,
      orderLinkKind: record.orderLinkKind,
      searchText: record.searchText,
    };
    await this.database.client.documentFiling.upsert({
      where: { documentId: record.documentId },
      create: { documentId: record.documentId, ...columns },
      update: { ...columns, updatedAt: new Date() },
    });
    await this.database.client.documentFilingPart.deleteMany({
      where: { documentId: record.documentId },
    });
    if (record.parts.length > 0) {
      await this.database.client.documentFilingPart.createMany({
        data: record.parts.map((part) => ({
          documentId: record.documentId,
          partNo: part.partNo,
          partKey: part.partKey,
        })),
      });
    }
    return true;
  }

  /** Removes the filing with its parts. True when there was one. */
  async remove(documentId: string): Promise<boolean> {
    const removed = await this.database.client.documentFiling.deleteMany({
      where: { documentId },
    });
    return removed.count === 1;
  }

  /** The stored filing and its parts, or null. Whatever reads it applies its own scope and masking. */
  async find(documentId: string) {
    const row = await this.database.client.documentFiling.findUnique({
      where: { documentId },
      include: { parts: { orderBy: { partKey: "asc" } } },
    });
    return row;
  }

  /**
   * The order a document is attached to, if any. A read of the attachment
   * table, which the orders module writes: the filing must hold the link
   * whichever change made it fresh, and documents never import orders.
   */
  async attachedOrderOf(documentId: string): Promise<string | null> {
    const link = await this.database.client.salesOrderAttachment.findUnique({
      where: { documentId },
      select: { orderNo: true },
    });
    return link?.orderNo ?? null;
  }

  /** The ids of live documents after `afterId`, in id order: a page of the rebuild. */
  async liveIdsAfter(afterId: string | null, size: number): Promise<string[]> {
    const rows = await this.database.client.document.findMany({
      where: {
        status: { not: "DELETED" },
        ...(afterId === null ? {} : { id: { gt: afterId } }),
      },
      orderBy: { id: "asc" },
      take: size,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }
}

function sameAs(
  stored: {
    readonly docType: string | null;
    readonly typeDecided: boolean;
    readonly customerNo: string | null;
    readonly companyName: string | null;
    readonly poNo: string | null;
    readonly poKey: string | null;
    readonly documentNo: string | null;
    readonly documentNoKey: string | null;
    readonly documentDate: Date | null;
    readonly amount: Prisma.Decimal | null;
    readonly currency: string | null;
    readonly valuesConfirmed: boolean;
    readonly storedById: string;
    readonly dedupeScope: string;
    readonly orderNo: string | null;
    readonly orderLinkKind: string | null;
    readonly searchText: string;
    readonly parts: readonly {
      readonly partKey: string;
      readonly partNo: string;
    }[];
  },
  next: FilingShape,
): boolean {
  const current: FilingShape = {
    docType: stored.docType,
    typeDecided: stored.typeDecided,
    customerNo: stored.customerNo,
    companyName: stored.companyName,
    poNo: stored.poNo,
    poKey: stored.poKey,
    documentNo: stored.documentNo,
    documentNoKey: stored.documentNoKey,
    documentDate:
      stored.documentDate === null
        ? null
        : stored.documentDate.toISOString().slice(0, 10),
    amount: stored.amount === null ? null : stored.amount.toFixed(2),
    currency: stored.currency,
    valuesConfirmed: stored.valuesConfirmed,
    storedById: stored.storedById,
    dedupeScope: stored.dedupeScope,
    orderNo: stored.orderNo,
    orderLinkKind: stored.orderLinkKind,
    searchText: stored.searchText,
    parts: stored.parts
      .map((part) => `${part.partKey}\u0000${part.partNo}`)
      .sort(),
  };
  const wanted = { ...next, parts: [...next.parts].sort() };
  return JSON.stringify(current) === JSON.stringify(wanted);
}
