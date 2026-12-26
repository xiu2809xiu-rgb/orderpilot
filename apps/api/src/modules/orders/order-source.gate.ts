import { Inject, Injectable, Logger } from "@nestjs/common";
import type {
  CreateSalesOrderBody,
  OrderFromDocumentRefusal,
  OrderSeed,
  OrderSourceDocument,
} from "@orderpilot/shared";
import type { AuthUser } from "../../auth/auth-context.js";
import { AuditService } from "../../audit/audit.service.js";
import { NotFoundError } from "../../common/domain-error.js";
import { UserRepository } from "../../users/user.repository.js";
import { ConnectorError } from "../connectors/domain/system-connector.js";
import { DocumentOrderSource } from "../documents/document-order-source.service.js";
import type { OrderSourceFacts } from "../documents/document-order-source.service.js";
import type {
  DocumentActor,
  DocumentRequest,
} from "../documents/document-types.js";
import { PoMasterLists } from "../master-data/po-master-lists.js";
import { normalisePoNumber } from "./domain/po-number.js";
import {
  OrderSeedBuilder,
  countKeptMatches,
} from "./domain/order-seed-builder.js";
import { SourceRefusedError } from "./domain/order-source-refusal.js";
import { PoMasterMatcher } from "./domain/po-master-match.js";
import { SalesOrderRepository } from "./sales-order.repository.js";

/** Who and where a write came from, with what the documents module needs of the sign-in. */
export interface SourceCaller {
  readonly actor: AuthUser;
  readonly ip: string | null;
  readonly traceId: string;
  /** The sign-in family, for the owner scope of a document. Left out in tests of typed orders. */
  readonly demo?: boolean | undefined;
  readonly sessionId?: string | undefined;
}

/** The documents module's view of the caller. */
export function documentActorOf(caller: SourceCaller): DocumentActor {
  return {
    userId: caller.actor.id,
    role: caller.actor.role,
    displayName: caller.actor.displayName,
    demo: caller.demo ?? false,
    sessionId: caller.sessionId ?? "",
  };
}

export function documentRequestOf(caller: SourceCaller): DocumentRequest {
  return { ip: caller.ip, traceId: caller.traceId };
}

/** Which route made a refusal, as a fixed word in its audit row. */
export type RefusalRoute = "seed" | "create";

/**
 * Everything the orders module asks of a confirmed document (P-55): the facts
 * and the judgements about them, the seed, and the refusal audit. It keeps
 * OrdersWriteService readable. The documents module answers facts and the
 * rules about an order are decided here.
 */
@Injectable()
export class OrderSourceGate {
  private readonly logger = new Logger(OrderSourceGate.name);

  constructor(
    @Inject(DocumentOrderSource)
    private readonly documents: DocumentOrderSource,
    @Inject(SalesOrderRepository)
    private readonly repository: SalesOrderRepository,
    @Inject(PoMasterLists) private readonly reader: PoMasterLists,
    @Inject(UserRepository) private readonly users: UserRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** The seed for a document: its facts, judged and matched. Audits its own refusals. */
  async seedOf(caller: SourceCaller, documentId: string): Promise<OrderSeed> {
    try {
      const facts = await this.documents.forOrder(
        documentActorOf(caller),
        documentId,
        documentRequestOf(caller),
      );
      this.requireOrderable(facts);
      return await this.seedFrom(facts);
    } catch (error) {
      await this.noteRefusal(error, documentId, "seed", caller);
      throw error;
    }
  }

  /**
   * The checks before the transaction, in this order: confirmed, a customer
   * PO, no order yet, the version the person saw, the PO number, the currency,
   * the warnings checked, then a live order holding this document or this file.
   * Audits its own refusals.
   */
  async admit(
    source: OrderSourceDocument,
    body: CreateSalesOrderBody,
    po: string,
    caller: SourceCaller,
  ): Promise<OrderSourceFacts> {
    try {
      const facts = await this.documents.forOrder(
        documentActorOf(caller),
        source.id,
        documentRequestOf(caller),
      );
      this.requireOrderable(facts);
      if (facts.version !== source.version)
        throw new SourceRefusedError("stale");
      this.requireAgreement(facts, source, po);
      // The file rule runs before the customer and PO number rule on purpose:
      // the same bytes are the same PO, not a new version of it, so "an order
      // was already made from this PO file" with its link is the right answer.
      // The PO revision panel stays for a changed PO in a different file.
      // By the document first, then by the file, as after a rollback (R1):
      // a save that lost a race to another save from this very document,
      // committed after the read above, then hears order_made, not file_ordered.
      const winner = await this.winnerOf(facts);
      if (winner !== null) throw winner;
      return facts;
    } catch (error) {
      await this.noteRefusal(error, source.id, "create", caller);
      throw error;
    }
  }

  /**
   * Inside the order's transaction and first in it: the document row's lock,
   * and the same checks again on the locked state. A document claimed here by
   * a faster save is `order_made`, which is why that check comes before the
   * version one.
   */
  async claim(
    facts: OrderSourceFacts,
    source: OrderSourceDocument,
    caller: SourceCaller,
  ): Promise<void> {
    const claim = await this.documents.claimForOrder(
      source.id,
      documentActorOf(caller),
    );
    if (claim === null) throw new NotFoundError("Document");
    if (claim.status !== "CONFIRMED")
      throw new SourceRefusedError("not_confirmed");
    if (claim.documentType !== "CUSTOMER_PO" || claim.readAs !== "CUSTOMER_PO")
      throw new SourceRefusedError("not_a_customer_po");
    if (claim.orderNo !== null)
      throw new SourceRefusedError("order_made", claim.orderNo);
    if (claim.version !== facts.version || claim.version !== source.version)
      throw new SourceRefusedError("stale");
  }

  async mark(
    facts: OrderSourceFacts,
    orderNo: string,
    caller: SourceCaller,
  ): Promise<void> {
    const done = await this.documents.markOrdered(
      facts.documentId,
      orderNo,
      documentActorOf(caller),
      documentRequestOf(caller),
    );
    if (!done) throw new SourceRefusedError("order_made");
  }

  /**
   * In the void's transaction, first: the document's row lock, before the
   * order's guarded update, as in a save, so the two never deadlock.
   */
  async lockForRelease(documentId: string): Promise<void> {
    await this.documents.lockForRelease(documentId);
  }

  /**
   * In the void's transaction, after the order's guarded update held: the
   * release and its audit row, which takes the audit chain last. A document
   * that is gone, or names another order, is left as it is.
   */
  async release(
    documentId: string,
    orderNo: string,
    caller: SourceCaller,
  ): Promise<void> {
    await this.documents.releaseFromOrder(
      documentId,
      orderNo,
      documentActorOf(caller),
      documentRequestOf(caller),
    );
  }

  /** What the saved order kept of the matches, recomputed here and never taken from the client. */
  async keptMatches(
    facts: OrderSourceFacts,
    customerNo: string,
    itemNos: readonly string[],
  ): Promise<{ customerMatched: boolean; linesMatched: number }> {
    return countKeptMatches(await this.seedFrom(facts), customerNo, itemNos);
  }

  /**
   * After the rollback: a unique violation names the live order that won, by
   * document first, then by file (R1). Null when neither holds one, and the
   * caller then looks at the PO number rule.
   */
  async winnerOf(facts: OrderSourceFacts): Promise<SourceRefusedError | null> {
    const byDocument = await this.repository.findLiveBySourceDocument(
      facts.documentId,
    );
    if (byDocument !== null)
      return new SourceRefusedError("order_made", byDocument);
    const byFile = await this.repository.findLiveBySourceFile(facts.sha256);
    return byFile === null
      ? null
      : new SourceRefusedError("file_ordered", byFile);
  }

  /**
   * One audit row for a refusal made by this path, with a code and never the
   * words. The document gate keeps its own rows for its 403 and 404, so
   * nothing else is written. A failed write never changes the answer.
   */
  async noteRefusal(
    error: unknown,
    documentId: string,
    route: RefusalRoute,
    caller: SourceCaller,
  ): Promise<void> {
    // A connector that cannot answer is an outage, not a refusal: the order
    // is held by the error itself (the seed fails closed), and no
    // `order.create.refused` row may say a person was refused.
    if (error instanceof ConnectorError) {
      this.logger.warn(
        `Master data was unavailable for an order from a document (${error.reason}).`,
      );
      return;
    }
    if (!(error instanceof SourceRefusedError)) return;
    await this.recordRefusal(error.reason, documentId, route, caller);
  }

  private async recordRefusal(
    reason: OrderFromDocumentRefusal,
    documentId: string,
    route: RefusalRoute,
    caller: SourceCaller,
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: {
          kind: "user",
          userId: caller.actor.id,
          role: caller.actor.role,
        },
        action: "order.create.refused",
        entityType: "Document",
        entityId: documentId,
        summary: `${caller.actor.displayName} was refused an order from a document`,
        changes: { reasonCode: reason, route, sourceDocumentId: documentId },
        ip: caller.ip,
        traceId: caller.traceId,
      });
    } catch (failure) {
      this.logger.error(
        `The audit row of an order refusal was not written: ${String(failure)}`,
      );
    }
  }

  private requireOrderable(facts: OrderSourceFacts): void {
    if (facts.status !== "CONFIRMED")
      throw new SourceRefusedError("not_confirmed");
    if (facts.documentType !== "CUSTOMER_PO" || facts.readAs !== "CUSTOMER_PO")
      throw new SourceRefusedError("not_a_customer_po");
    if (facts.orderNo !== null)
      throw new SourceRefusedError("order_made", facts.orderNo);
  }

  private requireAgreement(
    facts: OrderSourceFacts,
    source: OrderSourceDocument,
    po: string,
  ): void {
    const confirmed =
      facts.header.poNumber === null
        ? ""
        : normalisePoNumber(facts.header.poNumber);
    if (confirmed.toUpperCase() !== po.toUpperCase())
      throw new SourceRefusedError("po_number_differs");
    if (facts.header.currency?.trim().toUpperCase() !== "USD")
      throw new SourceRefusedError("currency_not_usd");
    if (!facts.warnings.every((w) => source.warningsChecked.includes(w)))
      throw new SourceRefusedError("warnings_not_checked");
  }

  private async seedFrom(facts: OrderSourceFacts): Promise<OrderSeed> {
    // Whole lists, because the mock's are small. A real connector (P-20)
    // needs a search here instead.
    const [customers, items, names] = await Promise.all([
      this.reader.customers(),
      this.reader.items(),
      this.users.namesByIds(
        facts.confirmedById === null ? [] : [facts.confirmedById],
      ),
    ]);
    return new OrderSeedBuilder(new PoMasterMatcher(customers, items)).build(
      facts,
      facts.confirmedById === null
        ? null
        : (names.get(facts.confirmedById) ?? null),
    );
  }
}
