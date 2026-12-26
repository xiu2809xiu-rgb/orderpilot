import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client.js";
import { Database } from "../../database/database.js";

/** One stored link. */
export interface AttachmentRow {
  readonly id: string;
  readonly orderNo: string;
  readonly documentId: string;
  readonly attachedById: string;
  readonly attachedAt: Date;
}

/** The document's unique index said no: another request attached it first. */
export class AttachmentTakenError extends Error {}

/** The only place the attachment table is read or written (#656). */
@Injectable()
export class OrderAttachmentRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * Locks the order row and answers its state, or null when there is no such
   * stored order. Take it after the document's lock and before the audit
   * chain: the order every path uses (ADR 0099, decision 7).
   */
  async lockOrder(
    orderNo: string,
  ): Promise<"DRAFT" | "SUBMITTED" | "VOID" | null> {
    const rows = await this.database.client.$queryRaw<
      { captureState: "DRAFT" | "SUBMITTED" | "VOID" }[]
    >`SELECT "captureState"::text AS "captureState" FROM "SalesOrder" WHERE "orderNo" = ${orderNo} FOR UPDATE`;
    return rows[0]?.captureState ?? null;
  }

  async insert(
    orderNo: string,
    documentId: string,
    attachedById: string,
  ): Promise<AttachmentRow> {
    try {
      return await this.database.client.salesOrderAttachment.create({
        data: { orderNo, documentId, attachedById },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new AttachmentTakenError();
      throw error;
    }
  }

  async findByDocument(documentId: string): Promise<AttachmentRow | null> {
    return this.database.client.salesOrderAttachment.findUnique({
      where: { documentId },
    });
  }

  /**
   * Links whose upload is still live. A deleted upload (ADR 0090) leaves a
   * tombstone and its link, which the list shows as Removed, but it must not
   * use up the cap: nothing else could free it.
   */
  async countOf(orderNo: string): Promise<number> {
    const links = await this.database.client.salesOrderAttachment.findMany({
      where: { orderNo },
      select: { documentId: true },
    });
    return this.database.client.document.count({
      where: {
        id: { in: links.map((link) => link.documentId) },
        status: { not: "DELETED" },
      },
    });
  }

  /** Oldest first, within the cap the service holds. */
  async listOf(orderNo: string): Promise<readonly AttachmentRow[]> {
    return this.database.client.salesOrderAttachment.findMany({
      where: { orderNo },
      orderBy: [{ attachedAt: "asc" }, { id: "asc" }],
    });
  }

  /** A void frees the documents: its links go. Returns how many. */
  async deleteOf(orderNo: string): Promise<number> {
    const { count } =
      await this.database.client.salesOrderAttachment.deleteMany({
        where: { orderNo },
      });
    return count;
  }
}
