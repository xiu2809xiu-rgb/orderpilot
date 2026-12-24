import { Inject, Injectable } from "@nestjs/common";
import type { OrderSourceRead } from "@orderpilot/shared";
import type { AuthUser } from "../../auth/auth-context.js";
import { DocumentOrderSource } from "../documents/document-order-source.service.js";
import { OrdersService } from "./orders.service.js";
import { SalesOrderRepository } from "./sales-order.repository.js";
import { documentActorOf, type SourceCaller } from "./order-source.gate.js";

/**
 * What an order says about the document it came from (R5). The order row holds
 * the facts; the documents module is asked only whether the document is still
 * there and the viewer's own. Nobody but its owner gets the id or the file
 * name, and the confirmer is never named: the audit trail holds that.
 */
@Injectable()
export class OrderSourceReadService {
  constructor(
    @Inject(SalesOrderRepository)
    private readonly repository: SalesOrderRepository,
    @Inject(DocumentOrderSource)
    private readonly documents: DocumentOrderSource,
    @Inject(OrdersService) private readonly orders: OrdersService,
  ) {}

  async read(
    orderNo: string,
    viewer: AuthUser,
    caller: Pick<SourceCaller, "demo" | "sessionId">,
  ): Promise<OrderSourceRead | null> {
    const stored = await this.repository.findByNo(orderNo);
    if (stored === null) {
      // A sample was never made from a document; an unknown number is a 404, as in the detail route.
      await this.orders.one(orderNo, viewer.role);
      return null;
    }
    const source = stored.source;
    if (source === null) return null;
    const described = await this.documents.describe(
      source.documentId,
      documentActorOf({ actor: viewer, ip: null, traceId: "", ...caller }),
    );
    const mine = described.exists && described.mine;
    return {
      mine,
      documentId: mine ? source.documentId : null,
      fileName: mine ? described.fileName : null,
      confirmedAt: source.confirmedAt.toISOString(),
      confirmedByYou: mine && source.confirmedById === viewer.id,
    };
  }
}
