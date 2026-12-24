import { Inject, Injectable } from "@nestjs/common";
import type {
  CreateSalesOrderBody,
  PatchSalesOrderBody,
  SalesOrderDetail,
  SubmitSalesOrderBody,
  VoidSalesOrderBody,
} from "@orderpilot/shared";
import type { AuthUser } from "../../auth/auth-context.js";
import { AuditService } from "../../audit/audit.service.js";
import {
  ConflictError,
  DomainError,
  NotFoundError,
  ValidationFailedError,
} from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { CustomerLookup } from "../master-data/customer-lookup.js";
import { ItemLookup } from "../master-data/item-lookup.js";
import { draftLines } from "./domain/draft-lines.js";
import { OrderMasking } from "./domain/order-masking.js";
import {
  DuplicateOrderError,
  HandoffRefusedError,
  OrderConflictError,
} from "./domain/order-errors.js";
import {
  OrderHandoff,
  type HandoffEffect,
  type OrderSubmitted,
} from "./domain/order-handoff.js";
import { submissionFact } from "./domain/order-submission.js";
import { normalisePoNumber } from "./domain/po-number.js";
import { SourceRefusedError } from "./domain/order-source-refusal.js";
import {
  SalesOrder,
  type OrderSource,
  type SalesOrderChanges,
} from "./domain/sales-order.js";
import { OrderAttachmentService } from "./order-attachment.service.js";
import { OrderSourceGate, type SourceCaller } from "./order-source.gate.js";
import type { OrderSourceFacts } from "../documents/document-order-source.service.js";
import { OrderNumberAllocator } from "./order-number.allocator.js";
import { OrdersService } from "./orders.service.js";
import { SalesOrderRepository } from "./sales-order.repository.js";

export type OrderWriter = AuthUser;

/** Where a write came from, so its audit event leads back to the request. */
export interface WriteInfo {
  readonly ip: string | null;
  readonly traceId: string;
  /** The sign-in's family, for the owner scope of a document an order is made from. */
  readonly demo?: boolean | undefined;
  readonly sessionId?: string | undefined;
}

/** The guarded void found the order changed: thrown to roll back what ran before it. */
class GuardMissedError extends Error {}

function sourceOf(facts: OrderSourceFacts): OrderSource {
  if (facts.confirmedById === null || facts.confirmedAt === null)
    throw new SourceRefusedError("not_confirmed");
  return {
    documentId: facts.documentId,
    fileSha256: facts.sha256,
    confirmedById: facts.confirmedById,
    confirmedAt: facts.confirmedAt,
  };
}

const STALE = "This order was changed by someone else. Reload it to see it.";

/**
 * Creates, changes, voids and submits draft orders (ADR 0047, 0073). A person's
 * click is the only trigger. Submit hands the order to area 2 through
 * OrderHandoff (ADR 0072, 0073) and posts nothing to Business Central. The
 * route's permission guard has already decided who may call; the guard audits
 * its own refusals, so nothing here asks the policy again.
 *
 * Duplicates are decided by the unique index, not by a read: the read only
 * gives a friendly answer early. When two requests race, the index refuses the
 * second, and the catch outside the transaction (Postgres has aborted it, so no
 * query can run inside) names the order that won.
 */
@Injectable()
export class OrdersWriteService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(SalesOrderRepository)
    private readonly repository: SalesOrderRepository,
    @Inject(OrderNumberAllocator)
    private readonly numbers: OrderNumberAllocator,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CustomerLookup) private readonly customers: CustomerLookup,
    @Inject(ItemLookup) private readonly items: ItemLookup,
    @Inject(OrderMasking) private readonly masking: OrderMasking,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(OrderHandoff) private readonly handoff: OrderHandoff,
    @Inject(OrderSourceGate) private readonly sources: OrderSourceGate,
    @Inject(OrderAttachmentService)
    private readonly attachments: OrderAttachmentService,
  ) {}

  async create(
    body: CreateSalesOrderBody,
    actor: OrderWriter,
    info: WriteInfo,
  ): Promise<SalesOrderDetail> {
    const po = normalisePoNumber(body.externalDocumentNo);
    await this.requireCustomer(body.customerNo);
    const lines = draftLines(body, {
      items: await this.items.detailsOf(body.lines.map((l) => l.itemNo)),
      canSeePrice: this.masking.canSeeAmount(actor.role),
      stored: [],
    });
    const source = body.sourceDocument;
    const caller: SourceCaller = { actor, ...info };
    const facts =
      source === undefined
        ? null
        : await this.sources.admit(source, body, po, caller);
    await this.refuseDuplicate(body.customerNo, po);
    // Computed before the transaction: master data is read here, never inside it.
    const kept =
      facts === null
        ? null
        : await this.sources.keptMatches(
            facts,
            body.customerNo,
            lines.map((line) => line.itemNo),
          );
    try {
      const orderNo = await this.database.transaction(async () => {
        // The document row's lock comes first, before the number allocator's:
        // a save, a void and a Reopen on one document then always take turns
        // in the same order and cannot deadlock.
        if (facts !== null && source !== undefined)
          await this.sources.claim(facts, source, caller);
        const no = await this.numbers.next();
        const order = await this.repository.insert(
          new SalesOrder({
            orderNo: no,
            navisionNo: null,
            captureState: "draft",
            customerNo: body.customerNo,
            externalDocumentNo: po,
            orderDate: body.orderDate,
            shipmentDate: body.shipmentDate,
            currencyCode: "USD",
            prepaymentPercent: body.prepaymentPercent,
            createdBy: actor.id,
            source: facts === null ? null : sourceOf(facts),
            lines,
          }),
        );
        if (facts !== null) await this.sources.mark(facts, no, caller);
        await this.audit.record({
          actor: { kind: "user", userId: actor.id, role: actor.role },
          action: "order.created",
          entityType: "Order",
          entityId: order.orderNo,
          summary: `${actor.displayName} created draft order ${order.orderNo}`,
          changes: {
            customerNo: order.customerNo,
            externalDocumentNo: order.externalDocumentNo,
            lines: order.lines.length,
            ...(facts !== null && source !== undefined && kept !== null
              ? {
                  sourceDocumentId: facts.documentId,
                  documentVersion: facts.version,
                  confirmedById: facts.confirmedById,
                  warningsChecked: source.warningsChecked.join(","),
                  ...kept,
                }
              : {}),
          },
          ip: info.ip,
          traceId: info.traceId,
        });
        return order.orderNo;
      });
      return await this.orders.one(orderNo, actor.role);
    } catch (error) {
      const named = await this.nameTheWinner(
        error,
        body.customerNo,
        po,
        undefined,
        facts,
      );
      if (source !== undefined)
        await this.sources.noteRefusal(named, source.id, "create", caller);
      throw named;
    }
  }

  async update(
    orderNo: string,
    body: PatchSalesOrderBody,
    actor: OrderWriter,
    info: WriteInfo,
  ): Promise<SalesOrderDetail> {
    const stored = await this.requireOrder(orderNo);
    // The draft rule first: a closed order is never "changed by someone else".
    stored.requireDraft("changed");
    if (stored.version !== body.version) throw new ConflictError(STALE);
    const { version, ...sent } = body;
    const po =
      sent.externalDocumentNo === undefined
        ? undefined
        : normalisePoNumber(sent.externalDocumentNo);
    if (po !== undefined) stored.requirePoNumberKept(po);
    if (sent.customerNo !== undefined)
      await this.requireCustomer(sent.customerNo);
    const lines =
      sent.lines === undefined
        ? undefined
        : draftLines(
            { lines: sent.lines },
            {
              items: await this.items.detailsOf(
                sent.lines.map((l) => l.itemNo),
              ),
              canSeePrice: this.masking.canSeeAmount(actor.role),
              stored: stored.lines.map((l) => l.toFacts()),
            },
          );
    const changes: SalesOrderChanges = {
      customerNo: sent.customerNo,
      externalDocumentNo: po,
      orderDate: sent.orderDate,
      shipmentDate: sent.shipmentDate,
      prepaymentPercent: sent.prepaymentPercent,
      lines,
    };
    const edited = stored.edit(changes);
    // A lines-only edit cannot make a duplicate; the index still decides a race.
    if (
      edited.customerNo !== stored.customerNo ||
      edited.externalDocumentNo !== stored.externalDocumentNo
    )
      await this.refuseDuplicate(
        edited.customerNo,
        edited.externalDocumentNo,
        orderNo,
      );
    try {
      const saved = await this.database.transaction(async () => {
        if (!(await this.repository.update(edited, version))) return false;
        await this.audit.record({
          actor: { kind: "user", userId: actor.id, role: actor.role },
          action: "order.updated",
          entityType: "Order",
          entityId: orderNo,
          summary: `${actor.displayName} changed draft order ${orderNo}`,
          changes: {
            fields: Object.keys(sent),
            ...(lines ? { lines: lines.length } : {}),
            version: { from: version, to: version + 1 },
          },
          ip: info.ip,
          traceId: info.traceId,
        });
        return true;
      });
      if (!saved) throw await this.whyRefused(orderNo);
      return await this.orders.one(orderNo, actor.role);
    } catch (error) {
      throw await this.nameTheWinner(
        error,
        edited.customerNo,
        edited.externalDocumentNo,
        orderNo,
      );
    }
  }

  async voidDraft(
    orderNo: string,
    body: VoidSalesOrderBody,
    actor: OrderWriter,
    info: WriteInfo,
  ): Promise<SalesOrderDetail> {
    const stored = await this.requireOrder(orderNo);
    stored.requireDraft("voided");
    if (stored.version !== body.version) throw new ConflictError(STALE);
    const documentId = stored.source?.documentId ?? null;
    const caller: SourceCaller = { actor, ...info };
    const done = await this.database
      .transaction(async () => {
        // The order every path takes: the document row, then the order row,
        // then the audit chain. The release writes an audit row, so it comes
        // after the guarded update, never before (an update holds the order
        // row and then waits for the chain). A missed guard rolls the lock
        // back, so a stale void never releases a document.
        if (documentId !== null) await this.sources.lockForRelease(documentId);
        if (!(await this.repository.markVoid(orderNo, body.version)))
          throw new GuardMissedError();
        if (documentId !== null)
          await this.sources.release(documentId, orderNo, caller);
        // Its attached files go free here, after the guarded update and before
        // the voided row, so the audit chain is still taken last (#656).
        await this.attachments.releaseAll(orderNo, caller);
        await this.audit.record({
          actor: { kind: "user", userId: actor.id, role: actor.role },
          action: "order.voided",
          entityType: "Order",
          entityId: orderNo,
          summary: `${actor.displayName} voided draft order ${orderNo}`,
          changes: {
            reason: body.reason,
            version: { from: body.version, to: body.version + 1 },
          },
          ip: info.ip,
          traceId: info.traceId,
        });
        return true;
      })
      .catch((error: unknown) => {
        if (error instanceof GuardMissedError) return false;
        throw error;
      });
    if (!done) throw await this.whyRefused(orderNo);
    return this.orders.one(orderNo, actor.role);
  }

  /**
   * One transaction, in this order: the guarded update, the handoff to area 2,
   * the audit row. A refusal from the handoff rolls all of it back, so the
   * refusal's own audit row is written afterwards, in a transaction of its own,
   * with the code and never the words (ADR 0073).
   */
  async submitDraft(
    orderNo: string,
    body: SubmitSalesOrderBody,
    actor: OrderWriter,
    info: WriteInfo,
    now: Date = new Date(),
  ): Promise<SalesOrderDetail> {
    const stored = await this.requireOrder(orderNo);
    stored.requireSubmittable();
    if (stored.version !== body.version) throw new ConflictError(STALE);
    const submitted = stored.submitted();
    await this.requireCustomer(stored.customerNo);
    await this.requireItems(stored.lines.map((line) => line.itemNo));
    const fact = submissionFact(
      submitted,
      { userId: actor.id, name: actor.displayName, role: actor.role },
      now,
      info,
    );
    let done: boolean;
    try {
      done = await this.database.transaction(async () => {
        if (!(await this.repository.markSubmitted(orderNo, body.version)))
          return false;
        const effect = await this.handOver(fact);
        await this.audit.record({
          actor: { kind: "user", userId: actor.id, role: actor.role },
          action: "order.submitted",
          entityType: "Order",
          entityId: orderNo,
          summary: `${actor.displayName} submitted order ${orderNo}`,
          changes: {
            lines: stored.lines.length,
            version: { from: body.version, to: body.version + 1 },
            poVersionNo: fact.poVersionNo,
            workflowEffect: effect,
          },
          ip: info.ip,
          traceId: info.traceId,
        });
        return true;
      });
    } catch (error) {
      if (!(error instanceof HandoffRefusedError)) throw error;
      await this.audit.record({
        actor: { kind: "user", userId: actor.id, role: actor.role },
        action: "order.submit.refused",
        entityType: "Order",
        entityId: orderNo,
        summary: `${actor.displayName}'s submit of order ${orderNo} was refused by the order flow`,
        changes: {
          refusedBy: "workflow",
          code: error.refusal.code,
          version: body.version,
        },
        ip: info.ip,
        traceId: info.traceId,
      });
      throw error.refusal;
    }
    if (!done) throw await this.whySubmitRefused(orderNo);
    return this.orders.one(orderNo, actor.role);
  }

  /**
   * A DomainError from area 2 is wrapped so that, outside the transaction, it
   * can be told from one of our own. Anything else is rethrown as it is.
   */
  private async handOver(fact: OrderSubmitted): Promise<HandoffEffect> {
    try {
      return (await this.handoff.submitted(fact)).effect;
    } catch (error) {
      throw error instanceof DomainError
        ? new HandoffRefusedError(error)
        : error;
    }
  }

  private async requireOrder(orderNo: string): Promise<SalesOrder> {
    // A sample is not stored, so it answers 404 here like any unknown number.
    const stored = await this.repository.findByNo(orderNo);
    if (!stored) throw new NotFoundError("Order");
    return stored;
  }

  private async requireCustomer(customerNo: string): Promise<void> {
    if ((await this.customers.namesOf([customerNo])).has(customerNo)) return;
    throw new ValidationFailedError([
      {
        path: "customerNo",
        message: "No customer has this Business Central number.",
      },
    ]);
  }

  /** Master data must still know every item by number, as a save requires. */
  private async requireItems(itemNos: readonly string[]): Promise<void> {
    const known = await this.items.detailsOf(itemNos);
    const issues = itemNos.flatMap((itemNo, index) =>
      known.has(itemNo)
        ? []
        : [
            {
              path: `lines.${String(index)}.itemNo`,
              message: "No item has this Business Central number.",
            },
          ],
    );
    if (issues.length > 0) throw new ValidationFailedError(issues);
  }

  private async refuseDuplicate(
    customerNo: string,
    po: string,
    exceptOrderNo?: string,
  ): Promise<void> {
    const live = await this.repository.findLiveByPo(
      customerNo,
      po,
      exceptOrderNo,
    );
    if (live) throw new DuplicateOrderError(po, live);
  }

  /** The guarded update said no: the order is no longer a draft, or someone saved first. */
  private async whyRefused(orderNo: string): Promise<ConflictError> {
    const now = await this.repository.findByNo(orderNo);
    if (now && !now.isDraft)
      return new ConflictError(
        `Order ${orderNo} is ${now.captureState}, so it cannot be changed. Only a draft can.`,
      );
    return new ConflictError(STALE);
  }

  /** The guarded submit said no: someone submitted or voided it, or saved first. */
  private async whySubmitRefused(orderNo: string): Promise<ConflictError> {
    const now = await this.repository.findByNo(orderNo);
    if (now && !now.isDraft) {
      try {
        now.requireSubmittable();
      } catch (error) {
        if (error instanceof ConflictError) return error;
        throw error;
      }
    }
    return new ConflictError(STALE);
  }

  /**
   * A refusal by the unique index becomes the duplicate answer when a live
   * order holds the pair now. Anything else is rethrown unchanged.
   */
  private async nameTheWinner(
    error: unknown,
    customerNo: string,
    po: string,
    exceptOrderNo?: string,
    facts: OrderSourceFacts | null = null,
  ): Promise<unknown> {
    if (!(error instanceof OrderConflictError)) return error;
    // The document and the file first: a unique violation names no index, and
    // the order that holds either is the answer the person needs.
    if (facts !== null) {
      const winner = await this.sources.winnerOf(facts);
      if (winner !== null) return winner;
    }
    const live = await this.repository.findLiveByPo(
      customerNo,
      po,
      exceptOrderNo,
    );
    return live ? new DuplicateOrderError(po, live) : error;
  }
}
