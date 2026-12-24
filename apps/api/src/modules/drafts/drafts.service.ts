import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  draftBodySchema,
  draftSubjectLineSchema,
  type Draft,
  type DraftCreate,
  type DraftDiscard,
  type DraftListQuery,
  type DraftUpdate,
  type Role,
} from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import {
  ConflictError,
  DomainError,
  NotFoundError,
  ValidationFailedError,
} from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import { DraftAiService } from "./draft-ai.service.js";
import { DraftOrderReader } from "./draft-order.reader.js";
import { DraftRepository, type StoredDraft } from "./draft.repository.js";
import { draftOf } from "./draft.mapper.js";
import {
  DraftContentGuard,
  type ContentSource,
} from "./domain/draft-content-guard.js";
import { draftDigest } from "./domain/draft-digest.js";
import {
  DraftContentRefusedError,
  DraftNotAvailableError,
} from "./domain/draft-errors.js";
import { DraftKinds } from "./domain/draft-kinds.js";
import { DraftLifecycle } from "./domain/draft-lifecycle.js";
import {
  parseRecipient,
  placeholderRecipientOf,
  type RecipientRefusal,
} from "./domain/recipient.js";
import type { DraftSourceOrder } from "./domain/draft-order.js";

/** Stands in the refusal row for a subject number that no read has vouched for. */
const UNCHECKED_SUBJECT = "unchecked";

/** Who is asking, and from which request. Built by the controller from the session. */
export interface DraftCaller {
  readonly userId: string;
  readonly role: Role;
  /** The request id: every audit row of the request carries it. */
  readonly requestId: string;
  readonly ip: string | null;
}

/** Why a request was refused, as the audit row of the refusal names it. */
type RefusalRule =
  "kind-or-subject" | "recipient" | "content" | "cap" | "price-masked";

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

const RECIPIENT_WORDS: Readonly<Record<RecipientRefusal, string>> = {
  empty: "Enter a recipient.",
  "too-long": "The address is too long.",
  form: "Enter one plain address, such as name@customers.example.test.",
  domain:
    "Only addresses on a reserved test domain are accepted, such as example.com or customers.example.test. No customer receives anything.",
};

/**
 * Drafts of customer messages: the use cases and their transactions (ADR 0104).
 * A draft is only a record. Nothing here sends anything, and no route reaches
 * the SENT status. Prisma stays in the repository.
 *
 * The order of work for a new draft is fixed by one rule: the AI gateway
 * refuses to run inside a transaction. So the order is read first (an order
 * the person cannot open is a 404 before any rule writes a row that names it),
 * then the rules and the cap on open drafts are checked (a cheap count, so no
 * model call is wasted), the text is made, and only then one transaction takes
 * the subject's lock, counts again, stores the draft and audits it.
 */
@Injectable()
export class DraftsService {
  private readonly logger = new Logger(DraftsService.name);
  private readonly lifecycle = new DraftLifecycle();
  private readonly kinds = new DraftKinds();
  private readonly guard = new DraftContentGuard();
  private readonly masking = new OrderMasking();

  constructor(
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(DraftOrderReader) private readonly orders: DraftOrderReader,
    @Inject(DraftAiService) private readonly ai: DraftAiService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Database) private readonly database: Database,
  ) {}

  async list(
    caller: DraftCaller,
    query: DraftListQuery,
  ): Promise<{ items: Draft[]; total: number }> {
    await this.assertMayReadPrices(caller);
    if (
      query.subjectNo !== undefined &&
      query.subjectType !== "SPR" &&
      !(await this.orders.canOpen(query.subjectNo, caller.role))
    ) {
      throw new NotFoundError("Order");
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
      return { items: items.map(draftOf), total };
    }
    // An unfiltered list must not show what a read by id or a list for one
    // order would answer 404 for. Each distinct order of the page is asked
    // once. The page is cut after it was read, so a page can hold fewer rows
    // than pageSize and total still counts every draft that matches the
    // filter: it is a count of drafts, not of drafts this person may open.
    const openable = await this.openableOrders(caller, items);
    return {
      items: items
        .filter(
          (row) => row.subjectType !== "ORDER" || openable.has(row.subjectNo),
        )
        .map(draftOf),
      total,
    };
  }

  /** The order numbers of a page that the person may open. An SPR draft names no order and is not asked. */
  private async openableOrders(
    caller: DraftCaller,
    rows: readonly StoredDraft[],
  ): Promise<Set<string>> {
    const orderNos = new Set(
      rows.filter((row) => row.subjectType === "ORDER").map((r) => r.subjectNo),
    );
    const checked = await Promise.all(
      [...orderNos].map(
        async (orderNo) =>
          [orderNo, await this.orders.canOpen(orderNo, caller.role)] as const,
      ),
    );
    return new Set(
      checked.filter(([, can]) => can).map(([orderNo]) => orderNo),
    );
  }

  async read(caller: DraftCaller, id: string): Promise<Draft> {
    await this.assertMayReadPrices(caller);
    return draftOf(await this.own(caller, id));
  }

  async create(caller: DraftCaller, input: DraftCreate): Promise<Draft> {
    await this.assertMayReadPrices(caller);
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
    await this.assertRoomBeforeWork(caller, input);
    const recipient = asked ?? placeholderRecipientOf(order.customerNo);
    const text = await this.textFor(caller, input, order);
    return this.store(caller, input, order, recipient, text);
  }

  async update(
    caller: DraftCaller,
    id: string,
    input: DraftUpdate,
  ): Promise<Draft> {
    await this.assertMayReadPrices(caller);
    const current = await this.own(caller, id);
    this.lifecycle.next(current.status, "edit");
    this.lifecycle.assertSeen(current.version, input.version);
    const recipient =
      input.recipient === undefined
        ? undefined
        : await this.recipientOrRefuse(caller, input.recipient, current);
    const subject = input.subject ?? current.subject;
    const body = input.body ?? current.body;
    // Whoever started the text, what a person saves now is a person's text.
    await this.assertContent(caller, `${subject}\n${body}`, "PERSON", current);

    const saved = await this.database.transaction(async () => {
      const row = await this.drafts.edit(
        id,
        input.version,
        { recipient, subject: input.subject, body: input.body },
        caller.userId,
        new Date(),
      );
      // The row moved between the read above and this compare and set.
      if (row === null) return this.raceLost(id);
      await this.record(caller, "draft.edited", row, {
        summary: "A draft message was edited.",
        changes: {
          ...this.shapeOf(row),
          fields: [
            ...(recipient === undefined ? [] : ["recipient"]),
            ...(input.subject === undefined ? [] : ["subject"]),
            ...(input.body === undefined ? [] : ["body"]),
          ],
        },
      });
      return row;
    });
    return draftOf(saved);
  }

  async discard(
    caller: DraftCaller,
    id: string,
    input: DraftDiscard,
  ): Promise<Draft> {
    await this.assertMayReadPrices(caller);
    const current = await this.own(caller, id);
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
      if (row === null) return this.raceLost(id);
      await this.record(caller, "draft.discarded", row, {
        summary: "A draft message was discarded.",
        changes: { ...this.shapeOf(row), reason: input.reason ?? null },
      });
      return row;
    });
    return draftOf(saved);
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
        input,
      );
      return written;
    }
    const starter = this.kinds.starterOf(input.kind, order.customerPoReference);
    // The same shared rules the database repeats: a starter that broke them
    // would be a 500 at the insert, with no audit row.
    return {
      subject: draftSubjectLineSchema.parse(starter.subject),
      body: draftBodySchema.parse(starter.body),
      ai: null,
    };
  }

  /**
   * A person's text can hold a price and cannot be masked field by field, so a
   * role that may not see prices reads no draft, even if the matrix grants it
   * drafts.read. The defaults never grant it, and a test says so; this is the
   * second line, as for documents.review.
   */
  private async assertMayReadPrices(caller: DraftCaller): Promise<void> {
    if (this.masking.canSeeAmount(caller.role)) return;
    await this.refuse(caller, "price-masked", null);
    throw new DomainError(
      "FORBIDDEN",
      "This role may not see prices, so it may not read draft messages.",
    );
  }

  /** The draft, if the person may open its order: an unknown id and an order they cannot open answer alike. */
  private async own(caller: DraftCaller, id: string): Promise<StoredDraft> {
    const row = await this.drafts.find(id);
    if (row === null) throw new NotFoundError("Draft");
    if (
      row.subjectType === "ORDER" &&
      !(await this.orders.canOpen(row.subjectNo, caller.role))
    ) {
      throw new NotFoundError("Draft");
    }
    return row;
  }

  private async assertAvailable(
    caller: DraftCaller,
    input: DraftCreate,
  ): Promise<void> {
    if (!this.kinds.hasKindsFor(input.subjectType)) {
      // No order was read for this subject, so its number is unchecked text
      // from the caller and the refusal row does not repeat it.
      await this.refuse(caller, "kind-or-subject", {
        ...input,
        subjectNo: UNCHECKED_SUBJECT,
      });
      throw new DraftNotAvailableError(
        "Drafts are not available for this kind of record yet.",
      );
    }
    if (!this.kinds.fits(input.kind, input.subjectType)) {
      await this.refuse(caller, "kind-or-subject", input);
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
    const parsed = parseRecipient(recipient);
    if (parsed.ok) return parsed.address;
    await this.refuse(caller, "recipient", current ?? null, {
      refusal: parsed.refusal,
    });
    throw new ValidationFailedError([
      { path: "recipient", message: RECIPIENT_WORDS[parsed.refusal] },
    ]);
  }

  private async assertContent(
    caller: DraftCaller,
    text: string,
    source: ContentSource,
    current: StoredDraft | DraftCreate | null,
  ): Promise<void> {
    const reason = this.guard.check(text, source);
    if (reason === null) return;
    await this.refuse(caller, "content", current, { reason });
    throw new DraftContentRefusedError(reason);
  }

  /** The cheap count before any work: a model call is not made for a draft that cannot be stored. */
  private async assertRoomBeforeWork(
    caller: DraftCaller,
    input: DraftCreate,
  ): Promise<void> {
    const open = await this.drafts.countOpen(
      input.subjectType,
      input.subjectNo,
    );
    if (this.lifecycle.hasRoom(open)) return;
    await this.refuse(caller, "cap", input);
    this.lifecycle.assertRoom(open);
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
        // counts the first one's draft and the cap of five holds.
        await this.drafts.lockSubject(input.subjectType, input.subjectNo);
        this.lifecycle.assertRoom(
          await this.drafts.countOpen(input.subjectType, input.subjectNo),
        );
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
        await this.record(caller, "draft.created", stored, {
          summary:
            text.ai === null
              ? "A draft message was started by a person."
              : "A draft message was written by the AI for a person.",
          changes: {
            ...this.shapeOf(stored),
            mode: input.mode,
            ...(text.ai === null ? {} : { ai: text.ai }),
          },
        });
        return stored;
      });
      return draftOf(row);
    } catch (error) {
      if (error instanceof ConflictError)
        await this.refuse(caller, "cap", input);
      throw error;
    }
  }

  private raceLost(id: string): never {
    this.logger.warn(
      { draftId: id },
      "A draft changed while it was being saved",
    );
    throw new ConflictError(
      "Someone changed this draft since you opened it. Reload it and try again.",
    );
  }

  /** What an audit row may say about a draft: sizes and a digest, never the text. */
  private shapeOf(row: StoredDraft): Record<string, unknown> {
    const domain = parseRecipient(row.recipient);
    return {
      kind: row.kind,
      subjectType: row.subjectType,
      subjectNo: row.subjectNo,
      origin: row.origin,
      version: row.version,
      recipientDomain: domain.ok ? domain.domain : null,
      subjectLength: row.subject.length,
      bodyLength: row.body.length,
      digest: draftDigest(row.recipient, row.subject, row.body),
    };
  }

  private record(
    caller: DraftCaller,
    action: string,
    row: StoredDraft,
    event: { summary: string; changes: Record<string, unknown> },
  ): Promise<unknown> {
    return this.audit.record({
      actor: { kind: "user", userId: caller.userId, role: caller.role },
      action,
      entityType: "Draft",
      entityId: row.id,
      summary: event.summary,
      changes: event.changes,
      ip: caller.ip,
      traceId: caller.requestId,
    });
  }

  /**
   * A refusal is audited in a transaction of its own, because the request's
   * own work is rolled back or never started. One row to a refused request,
   * with the rule and sizes and never the refused text. An audit outage is
   * logged and does not change the answer.
   */
  private async refuse(
    caller: DraftCaller,
    rule: RefusalRule,
    about: DraftCreate | StoredDraft | null,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: { kind: "user", userId: caller.userId, role: caller.role },
        action: "draft.refused",
        entityType: "Draft",
        entityId:
          about === null ? "none" : "id" in about ? about.id : about.subjectNo,
        summary: "A draft message request was refused by a rule.",
        changes: {
          rule,
          ...(about === null
            ? {}
            : {
                kind: about.kind,
                subjectType: about.subjectType,
                subjectNo: about.subjectNo,
              }),
          ...extra,
        },
        ip: caller.ip,
        traceId: caller.requestId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId: caller.requestId,
          rule,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a draft refusal",
      );
    }
  }
}
