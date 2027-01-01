import { Inject, Injectable } from "@nestjs/common";
import type {
  DraftKind,
  DraftOrigin,
  DraftStatus,
  DraftSubjectType,
  PageQuery,
} from "@orderpilot/shared";
import { Database } from "../../database/database.js";
import type { Draft } from "../../generated/prisma/client.js";

export type StoredDraft = Draft;

export interface NewDraft {
  readonly kind: DraftKind;
  readonly subjectType: DraftSubjectType;
  readonly subjectNo: string;
  readonly customerNo: string | null;
  readonly recipient: string;
  readonly subject: string;
  readonly body: string;
  readonly origin: DraftOrigin;
  readonly ai: {
    readonly provider: string;
    readonly model: string;
    readonly mock: boolean;
    readonly promptVersion: string;
    readonly traceId: string;
  } | null;
  readonly draftedById: string;
}

export interface DraftFilter {
  readonly subjectType?: DraftSubjectType | undefined;
  readonly subjectNo?: string | undefined;
  readonly status?: DraftStatus | undefined;
}

/** The fields a person's edit may change. Anything left out stays as it is. */
export interface DraftChange {
  readonly recipient?: string | undefined;
  readonly subject?: string | undefined;
  readonly body?: string | undefined;
}

/** What a send writes into the row, as it left: the text cannot change after. */
export interface SentDraft {
  readonly personId: string;
  readonly at: Date;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly digest: string;
  readonly messageId: string;
}

/**
 * The only place Prisma is called for drafts. Every change is a compare and
 * set on the version and the DRAFT status, so a draft that moved on since it
 * was read is never overwritten, whatever the service did before.
 */
@Injectable()
export class DraftRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  async create(row: NewDraft): Promise<StoredDraft> {
    return this.database.client.draft.create({
      data: {
        kind: row.kind,
        subjectType: row.subjectType,
        subjectNo: row.subjectNo,
        customerNo: row.customerNo,
        recipient: row.recipient,
        subject: row.subject,
        body: row.body,
        origin: row.origin,
        aiProvider: row.ai?.provider ?? null,
        aiModel: row.ai?.model ?? null,
        aiMock: row.ai?.mock ?? null,
        aiPromptVersion: row.ai?.promptVersion ?? null,
        aiTraceId: row.ai?.traceId ?? null,
        draftedById: row.draftedById,
      },
    });
  }

  find(id: string): Promise<StoredDraft | null> {
    return this.database.client.draft.findUnique({ where: { id } });
  }

  /** Newest first, with the id as the tie-break so a page never repeats a row. */
  async list(
    filter: DraftFilter,
    page: PageQuery,
  ): Promise<{ items: StoredDraft[]; total: number }> {
    const where = {
      ...(filter.subjectType === undefined
        ? {}
        : { subjectType: filter.subjectType }),
      ...(filter.subjectNo === undefined
        ? {}
        : { subjectNo: filter.subjectNo }),
      ...(filter.status === undefined ? {} : { status: filter.status }),
    };
    const client = this.database.client;
    const [items, total] = await Promise.all([
      client.draft.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
      }),
      client.draft.count({ where }),
    ]);
    return { items, total };
  }

  /** The open drafts of one subject, which are five at most: what each is, and its text. */
  open(
    subjectType: DraftSubjectType,
    subjectNo: string,
  ): Promise<Pick<StoredDraft, "kind" | "body">[]> {
    return this.database.client.draft.findMany({
      where: { subjectType, subjectNo, status: "DRAFT" },
      select: { kind: true, body: true },
    });
  }

  /**
   * Takes a lock on one subject's drafts until the transaction ends, so two
   * creates for the same order count the open drafts one after the other. It
   * is an advisory lock keyed by the subject, not a row lock, because the
   * first draft of an order has no row to lock. Must run inside a transaction.
   */
  async lockSubject(
    subjectType: DraftSubjectType,
    subjectNo: string,
  ): Promise<void> {
    await this.database.client.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended(${`draft-cap:${subjectType}:${subjectNo}`}, 0))`;
  }

  /**
   * Takes the draft's row lock until the transaction ends, then reads the row
   * as it is now. A second sender, an edit and a discard all wait here or at
   * their own update, then find the row changed. Must run inside a
   * transaction: outside one the lock is gone before this returns.
   */
  async lockForSend(id: string): Promise<StoredDraft | null> {
    const client = this.database.client;
    await client.$queryRaw`SELECT id FROM "Draft" WHERE id = ${id}::uuid FOR UPDATE`;
    return client.draft.findUnique({ where: { id } });
  }

  /**
   * The send's compare and set: SENT, the seven sent columns and a higher
   * version, if the draft is still the DRAFT at this version. Null when it
   * is not. Must run inside the transaction that holds the row lock.
   */
  async markSent(
    id: string,
    seenVersion: number,
    sent: SentDraft,
  ): Promise<StoredDraft | null> {
    const done = await this.database.client.draft.updateMany({
      where: { id, version: seenVersion, status: "DRAFT" },
      data: {
        status: "SENT",
        sentById: sent.personId,
        sentAt: sent.at,
        sentTo: sent.to,
        sentSubject: sent.subject,
        sentBody: sent.body,
        sentDigest: sent.digest,
        sentMessageId: sent.messageId,
        version: { increment: 1 },
        updatedAt: sent.at,
      },
    });
    return done.count === 1 ? this.find(id) : null;
  }

  /** The edit, if the draft is still the DRAFT at this version. Null when it is not. */
  async edit(
    id: string,
    seenVersion: number,
    change: DraftChange,
    editorId: string,
    now: Date,
  ): Promise<StoredDraft | null> {
    const done = await this.database.client.draft.updateMany({
      where: { id, version: seenVersion, status: "DRAFT" },
      data: {
        ...(change.recipient === undefined
          ? {}
          : { recipient: change.recipient }),
        ...(change.subject === undefined ? {} : { subject: change.subject }),
        ...(change.body === undefined ? {} : { body: change.body }),
        version: { increment: 1 },
        editedById: editorId,
        editedAt: now,
        updatedAt: now,
      },
    });
    return done.count === 1 ? this.find(id) : null;
  }

  async discard(
    id: string,
    seenVersion: number,
    reason: string | null,
    personId: string,
    now: Date,
  ): Promise<StoredDraft | null> {
    const done = await this.database.client.draft.updateMany({
      where: { id, version: seenVersion, status: "DRAFT" },
      data: {
        status: "DISCARDED",
        version: { increment: 1 },
        discardedById: personId,
        discardedAt: now,
        discardReason: reason,
        updatedAt: now,
      },
    });
    return done.count === 1 ? this.find(id) : null;
  }
}
