import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  ORDER_ATTACHMENTS_MAX,
  type AttachDocumentBody,
  type OrderAttachment,
} from "@orderpilot/shared";
import type { AuthUser } from "../../auth/auth-context.js";
import { AuditService } from "../../audit/audit.service.js";
import { NotFoundError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { DocumentOrderSource } from "../documents/document-order-source.service.js";
import { AttachRefusedError } from "./domain/order-attach-refusal.js";
import {
  AttachmentTakenError,
  OrderAttachmentRepository,
  type AttachmentRow,
} from "./order-attachment.repository.js";
import { documentActorOf, type SourceCaller } from "./order-source.gate.js";
import { OrdersService } from "./orders.service.js";
import { SalesOrderRepository } from "./sales-order.repository.js";

/**
 * Files attached to an order (#656, ADR 0099 amendment). The file was uploaded
 * through POST /documents, with all its rules; this service only links it. The
 * link and its audit row commit together, and a refusal is audited once, after
 * the rollback, with a code and never the words.
 *
 * Lock order, as every path of the order (ADR 0099): the document row, then
 * the order row, then the audit chain. A link is not part of the order's
 * content, so the order's version does not move.
 */
@Injectable()
export class OrderAttachmentService {
  private readonly logger = new Logger(OrderAttachmentService.name);

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(OrderAttachmentRepository)
    private readonly links: OrderAttachmentRepository,
    @Inject(SalesOrderRepository)
    private readonly orders: SalesOrderRepository,
    @Inject(DocumentOrderSource)
    private readonly documents: DocumentOrderSource,
    @Inject(OrdersService) private readonly reader: OrdersService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async attach(
    orderNo: string,
    body: AttachDocumentBody,
    caller: SourceCaller,
  ): Promise<OrderAttachment> {
    // A sample was never stored, so it answers 404 like any unknown number.
    if ((await this.orders.findByNo(orderNo)) === null)
      throw new NotFoundError("Order");
    try {
      const row = await this.database.transaction(async () => {
        const claim = await this.documents.claimForOrder(
          body.documentId,
          documentActorOf(caller),
        );
        if (claim === null) throw new AttachRefusedError("document_not_found");
        const state = await this.links.lockOrder(orderNo);
        if (state === null) throw new NotFoundError("Order");
        if (state === "VOID") throw new AttachRefusedError("order_closed");
        if (claim.orderNo !== null) throw new AttachRefusedError("is_source");
        if ((await this.links.findByDocument(body.documentId)) !== null)
          throw new AttachRefusedError("already_attached");
        const held = await this.links.countOf(orderNo);
        if (held >= ORDER_ATTACHMENTS_MAX)
          throw new AttachRefusedError("too_many");
        const inserted = await this.links.insert(
          orderNo,
          body.documentId,
          caller.actor.id,
        );
        await this.documents.fileAttached(body.documentId);
        await this.audit.record({
          actor: {
            kind: "user",
            userId: caller.actor.id,
            role: caller.actor.role,
          },
          action: "order.attachment-added",
          entityType: "Order",
          entityId: orderNo,
          summary: `${caller.actor.displayName} attached a file to order ${orderNo}`,
          changes: {
            documentId: body.documentId,
            attachments: held + 1,
          },
          ip: caller.ip,
          traceId: caller.traceId,
        });
        return inserted;
      });
      return await this.viewOf(row, caller.actor, caller);
    } catch (error) {
      const refusal =
        error instanceof AttachmentTakenError
          ? new AttachRefusedError("already_attached")
          : error;
      await this.noteRefusal(refusal, orderNo, body.documentId, caller);
      throw refusal;
    }
  }

  async list(
    orderNo: string,
    viewer: AuthUser,
    caller: Pick<SourceCaller, "demo" | "sessionId">,
  ): Promise<readonly OrderAttachment[]> {
    if ((await this.orders.findByNo(orderNo)) === null) {
      // A sample holds no file; an unknown number is a 404, as in the detail route.
      await this.reader.one(orderNo, viewer.role);
      return [];
    }
    const rows = await this.links.listOf(orderNo);
    return Promise.all(
      rows.map((row) =>
        this.viewOf(row, viewer, {
          actor: viewer,
          ip: null,
          traceId: "",
          ...caller,
        }),
      ),
    );
  }

  /**
   * In the void's transaction, after its guarded update held: the links go,
   * so the documents are free again, and one audit row says how many. Nothing
   * is written for an order with no link.
   */
  async releaseAll(orderNo: string, caller: SourceCaller): Promise<void> {
    const freed = await this.links.listOf(orderNo);
    const count = await this.links.deleteOf(orderNo);
    if (count === 0) return;
    await this.documents.filesFreed(freed.map((link) => link.documentId));
    await this.audit.record({
      actor: {
        kind: "user",
        userId: caller.actor.id,
        role: caller.actor.role,
      },
      action: "order.attachments-released",
      entityType: "Order",
      entityId: orderNo,
      summary: `${caller.actor.displayName} voided order ${orderNo}, which freed its attached files`,
      changes: { attachments: count },
      ip: caller.ip,
      traceId: caller.traceId,
    });
  }

  private async viewOf(
    row: AttachmentRow,
    viewer: AuthUser,
    caller: SourceCaller,
  ): Promise<OrderAttachment> {
    const described = await this.documents.describeAttached(
      row.documentId,
      documentActorOf({ ...caller, actor: viewer }),
    );
    return {
      id: row.id,
      attachedAt: row.attachedAt.toISOString(),
      state: described.state,
      mine: described.mine,
      documentId: described.mine ? row.documentId : null,
      fileName: described.fileName,
    };
  }

  /** One audit row for a refusal of this path. A failed write never changes the answer. */
  private async noteRefusal(
    error: unknown,
    orderNo: string,
    documentId: string,
    caller: SourceCaller,
  ): Promise<void> {
    if (!(error instanceof AttachRefusedError)) return;
    try {
      await this.audit.record({
        actor: {
          kind: "user",
          userId: caller.actor.id,
          role: caller.actor.role,
        },
        action: "order.attachment.refused",
        entityType: "Order",
        entityId: orderNo,
        summary: `${caller.actor.displayName} was refused a file on an order`,
        changes: { reasonCode: error.reason, documentId },
        ip: caller.ip,
        traceId: caller.traceId,
      });
    } catch (failure) {
      this.logger.error(
        `The audit row of an attachment refusal was not written: ${String(failure)}`,
      );
    }
  }
}
