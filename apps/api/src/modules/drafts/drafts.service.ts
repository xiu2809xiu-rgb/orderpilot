import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  draftBodySchema,
  draftSubjectLineSchema,
  type Draft,
  type DraftCreate,
  type DraftDiscard,
  type DraftListQuery,
  type DraftUpdate,
} from "@orderpilot/shared";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { parseReservedAddress } from "../mail/domain/reserved-address.js";
import { DraftAccess } from "./draft-access.js";
import { DraftAuditor } from "./draft-auditor.js";
import type { DraftCaller } from "./draft-caller.js";
import { raceLost } from "./draft-race-lost.js";
import { DraftAiService } from "./draft-ai.service.js";
import { DraftOrderReader } from "./draft-order.reader.js";
import { DraftRepository, type StoredDraft } from "./draft.repository.js";
import { DraftViews } from "./draft-views.js";
import {
  DraftContentGuard,
  type ContentSource,
} from "./domain/draft-content-guard.js";
import {
  DraftContentRefusedError,
  DraftNotAvailableError,
  RequestOpenError,
} from "./domain/draft-errors.js";
import { DraftKinds } from "./domain/draft-kinds.js";
import { DraftLifecycle } from "./domain/draft-lifecycle.js";
import type { DraftOrder, DraftSourceOrder } from "./domain/draft-order.js";
import { ownWordsOf } from "./domain/own-words.js";
import { placeholderRecipientOf } from "./domain/recipient.js";
import { recipientRefusedError } from "./domain/recipient-words.js";
import { quantitiesNow } from "./domain/revision-request.js";

/** Stands in the refusal row for a subject number that no read has vouched for. */
const UNCHECKED_SUBJECT = "unchecked";

/** The text of a draft before it is stored, and who wrote it. */
export interface DraftText {
  readonly subject: string;
  readonly body: string;
  readonly ai: {
    readonly provider: string;
    readonly model: string;
    readonly mock: boolean;
    readonly promptVersion: string;
    readonly traceId: string;
  } | null;
}

/**
 * Drafts of customer messages: the use cases and their transactions (ADR 0104).
 * A draft is a record. This service sends nothing and never reaches the SENT
 * status: that is DraftSendService, for a person who holds drafts.send. Prisma
 * stays in the repository.
 *
 * The order of work for a new draft is fixed by one rule: the AI gateway
 * refuses to run inside a transaction. So the order is read first (an order
 * the person cannot open is a 404 before any rule writes a row that names it),
 * then the rules and the room for one more draft are checked (a cheap read, so
 * no model call is wasted), the text is made, and only then one transaction
 * takes the subject's lock, checks the room again, stores the draft and audits it.
 */
@Injectable()
export class DraftsService {
  private readonly logger = new Logger(DraftsService.name);
  private readonly lifecycle = new DraftLifecycle();
  private readonly kinds = new DraftKinds();
  private readonly guard = new DraftContentGuard();

  constructor(
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(DraftOrderReader) private readonly orders: DraftOrderReader,
    @Inject(DraftAiService) private readonly ai: DraftAiService,
    @Inject(DraftAuditor) private readonly auditor: DraftAuditor,
    @Inject(DraftAccess) private readonly access: DraftAccess,
    @Inject(DraftViews) private readonly views: DraftViews,
    @Inject(Database) private readonly database: Database,
  ) {}

  async list(
    caller: DraftCaller,
    query: DraftListQuery,
  ): Promise<{ items: Draft[]; total: number }> {
    await this.access.assertMayReadPrices(caller);
    const orders = new Map<string, DraftOrder>();
    if (query.subjectNo !== undefined && query.subjectType !== "SPR") {
      const order = await this.orders.open(query.subjectNo, caller.role);
      if (order === null) throw new NotFoundError("Order");
      orders.set(query.subjectNo, order);
    }
    const { items, total } = await this.drafts.list(
      {
        subjectType: query.subjectType,
        subjectNo: query.subjectNo,
        status: query.status,
      },
      { page: query.page, pageSize: query.pageSize },
    );
    if (query.subjectNo !== undefined) {
      return { items: await this.views.many(items, orders), total };
    }
    // An unfiltered list must not show what a read by id or a list for one
    // order would answer 404 for. Each distinct order of the page is asked
    // once. The page is cut after it was read, so a page can hold fewer rows
    // than pageSize and total still counts every draft that matches the
    // filter: it is a count of drafts, not of drafts this person may open.
    const openable = await this.openableOrders(caller, items);
    const shown = items.filter(
      (row) => row.subjectType !== "ORDER" || openable.has(row.subjectNo),
    );
    return { items: await this.views.many(shown, openable), total };
  }

  /** The orders of a page that the person may open, by number. An SPR draft names no order and is not asked. */
  private async openableOrders(
    caller: DraftCaller,
    rows: readonly StoredDraft[],
  ): Promise<Map<string, DraftOrder>> {
    const orderNos = new Set(
      rows.filter((row) => row.subjectType === "ORDER").map((r) => r.subjectNo),
    );
    const found = await Promise.all(
      [...orderNos].map((orderNo) => this.orders.open(orderNo, caller.role)),
    );
    return new Map(
      found.flatMap((order) =>
        order ? [[order.orderNo, order] as const] : [],
      ),
    );
  }

  async read(caller: DraftCaller, id: string): Promise<Draft> {
    await this.access.assertMayReadPrices(caller);
    const { row, order } = await this.access.own(caller, id);
    return this.views.one(row, order);
  }

  async create(caller: DraftCaller, input: DraftCreate): Promise<Draft> {
    await this.access.assertMayReadPrices(caller);
    // The order is read first. An order that does not exist, or that the
    // person cannot open, answers 404 before any rule can write a refusal row
    // that names it, so nobody can plant audit rows about orders they cannot see.
    const order =
      input.subjectType === "ORDER"
        ? await this.orders.read(input.subjectNo, caller.role)
        : null;
    await this.assertAvailable(caller, input);
    if (order === null) {
      throw new DraftNotAvailableError(
        "Drafts are not available for this kind of record yet.",
      );
    }
    const asked =
      input.recipient === undefined
        ? null
        : await this.recipientOrRefuse(caller, input.recipient);
    // Before the text is made, so no model is asked for one that cannot be stored.
    await this.assertRoom(input, order).catch((error: unknown) =>
      this.noRoom(caller, input, error),
    );
    const recipient = asked ?? placeholderRecipientOf(order.customerNo);
    const text = await this.textFor(caller, input, order);
    return this.store(caller, input, order, recipient, text);
  }

  async update(
    caller: DraftCaller,
    id: string,
    input: DraftUpdate,
  ): Promise<Draft> {
    await this.access.assertMayReadPrices(caller);
    const { row: current, order } = await this.access.own(caller, id);
    this.lifecycle.next(current.status, "edit");
    this.lifecycle.assertSeen(current.version, input.version);
    const recipient =
      input.recipient === undefined
        ? undefined
        : await this.recipientOrRefuse(caller, input.recipient, current);
    const subject = input.subject ?? current.subject;
    const body = input.body ?? current.body;
    // Whoever started the text, what a person saves now is a person's text.
    await this.assertContent(
      caller,
      `${subject}\n${body}`,
      "PERSON",
      order,
      current,
    );

    const saved = await this.database.transaction(async () => {
      const row = await this.drafts.edit(
        id,
        input.version,
        { recipient, subject: input.subject, body: input.body },
        caller.userId,
        new Date(),
      );
      // The row moved between the read above and this compare and set.
      if (row === null) return raceLost(this.logger, id);
      await this.auditor.record(caller, "draft.edited", row, {
        summary: "A draft message was edited.",
        changes: {
          ...this.auditor.shapeOf(row),
          fields: [
            ...(recipient === undefined ? [] : ["recipient"]),
            ...(input.subject === undefined ? [] : ["subject"]),
            ...(input.body === undefined ? [] : ["body"]),
          ],
        },
      });
      return row;
    });
    return this.views.one(saved, order);
  }

  async discard(
    caller: DraftCaller,
    id: string,
    input: DraftDiscard,
  ): Promise<Draft> {
    await this.access.assertMayReadPrices(caller);
    const { row: current, order } = await this.access.own(caller, id);
    this.lifecycle.next(current.status, "discard");
    this.lifecycle.assertSeen(current.version, input.version);
    const saved = await this.database.transaction(async () => {
      const row = await this.drafts.discard(
        id,
        input.version,
        input.reason ?? null,
        caller.userId,
        new Date(),
      );
      if (row === null) return raceLost(this.logger, id);
      await this.auditor.record(caller, "draft.discarded", row, {
        summary: "A draft message was discarded.",
        changes: { ...this.auditor.shapeOf(row), reason: input.reason ?? null },
      });
      return row;
    });
    return this.views.one(saved, order);
  }

  /**
   * The text of a new draft. The AI's runs outside any transaction, as the
   * gateway requires, and its answer passes the content guard before a draft
   * exists: a PO line can carry an instruction (ADR 0100), and a model that
   * obeyed it must not get a link or an amount into a message.
   */
  private async textFor(
    caller: DraftCaller,
    input: DraftCreate,
    order: DraftSourceOrder,
  ): Promise<DraftText> {
    if (input.mode === "ai") {
      const written = await this.ai.write(caller, input.kind, order);
      await this.assertContent(
        caller,
        `${written.subject}\n${written.body}`,
        "AI",
        order,
        input,
      );
      return written;
    }
    const starter = this.kinds.starterOf(input.kind, order);
    // The same shared rules the database repeats: a starter that broke them
    // would be a 500 at the insert, with no audit row.
    return {
      subject: draftSubjectLineSchema.parse(starter.subject),
      body: draftBodySchema.parse(starter.body),
      ai: null,
    };
  }

  private async assertAvailable(
    caller: DraftCaller,
    input: DraftCreate,
  ): Promise<void> {
    if (!this.kinds.hasKindsFor(input.subjectType)) {
      // No order was read for this subject, so its number is unchecked text
      // from the caller and the refusal row does not repeat it.
      await this.auditor.refuse(caller, "kind-or-subject", {
        ...input,
        subjectNo: UNCHECKED_SUBJECT,
      });
      throw new DraftNotAvailableError(
        "Drafts are not available for this kind of record yet.",
      );
    }
    if (!this.kinds.fits(input.kind, input.subjectType)) {
      await this.auditor.refuse(caller, "kind-or-subject", input);
      throw new DraftNotAvailableError(
        "This kind of message is not written for this record.",
      );
    }
  }

  private async recipientOrRefuse(
    caller: DraftCaller,
    recipient: string,
    current?: StoredDraft,
  ): Promise<string> {
    const parsed = parseReservedAddress(recipient);
    if (parsed.ok) return parsed.address;
    await this.auditor.refuse(caller, "recipient", current ?? null, {
      refusal: parsed.refusal,
    });
    throw recipientRefusedError(parsed.refusal);
  }

  private async assertContent(
    caller: DraftCaller,
    text: string,
    source: ContentSource,
    order: DraftOrder | null,
    current: StoredDraft | DraftCreate,
  ): Promise<void> {
    const reason = this.guard.check(
      text,
      source,
      order ? ownWordsOf(order) : [],
    );
    if (reason === null) return;
    await this.auditor.refuse(caller, "content", current, { reason });
    throw new DraftContentRefusedError(reason);
  }

  /**
   * Throws a ConflictError for a draft too many: the sixth open one of an
   * order, or a second request for a revised PO beside one that can be sent. A
   * request whose quantities are not today's any more does not count.
   */
  private async assertRoom(
    input: DraftCreate,
    order: DraftSourceOrder,
  ): Promise<void> {
    const open = await this.drafts.open(input.subjectType, input.subjectNo);
    this.lifecycle.assertRoom(open.length);
    if (input.kind !== "CUSTOMER_REVISE_PO") return;
    const isOpen = open.some(
      ({ kind, body }) =>
        kind === input.kind && quantitiesNow(body, order.short) === null,
    );
    if (isOpen) throw new RequestOpenError();
  }

  /** Audits a draft that found no room, and throws on what stopped it. */
  private async noRoom(
    caller: DraftCaller,
    input: DraftCreate,
    error: unknown,
  ): Promise<never> {
    if (error instanceof ConflictError) {
      const rule = error instanceof RequestOpenError ? "request-open" : "cap";
      await this.auditor.refuse(caller, rule, input);
    }
    throw error;
  }

  private async store(
    caller: DraftCaller,
    input: DraftCreate,
    order: DraftSourceOrder,
    recipient: string,
    text: DraftText,
  ): Promise<Draft> {
    try {
      const row = await this.database.transaction(async () => {
        // Two creates for one order wait here for each other, so the second
        // finds the first one's draft and both rules on room hold.
        await this.drafts.lockSubject(input.subjectType, input.subjectNo);
        await this.assertRoom(input, order);
        const stored = await this.drafts.create({
          kind: input.kind,
          subjectType: input.subjectType,
          subjectNo: input.subjectNo,
          customerNo: order.customerNo,
          recipient,
          subject: text.subject,
          body: text.body,
          origin: text.ai === null ? "PERSON" : "AI",
          ai: text.ai,
          draftedById: caller.userId,
        });
        await this.auditor.record(caller, "draft.created", stored, {
          summary:
            text.ai === null
              ? "A draft message was started by a person."
              : "A draft message was written by the AI for a person.",
          changes: {
            ...this.auditor.shapeOf(stored),
            mode: input.mode,
            ...(text.ai === null ? {} : { ai: text.ai }),
          },
        });
        return stored;
      });
      return await this.views.one(row, order);
    } catch (error) {
      return this.noRoom(caller, input, error);
    }
  }
}
