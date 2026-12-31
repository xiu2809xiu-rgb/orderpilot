import { Inject, Injectable } from "@nestjs/common";
import type { Period } from "../../common/period.js";
import { Database } from "../../database/database.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { dedupeScopeOf, STAFF_SCOPE } from "./domain/document-scope.js";
import type { ScopeActor } from "./domain/document-scope.js";

const ROW = {
  id: true,
  objectKey: true,
  sha256: true,
  byteSize: true,
  status: true,
  createdAt: true,
  dedupeScope: true,
  pageCount: true,
  objectDeletedAt: true,
  confirmedAt: true,
  confirmedById: true,
  classification: { select: { decidedAt: true, decidedById: true } },
  payee: { select: { issuer: true } },
  filing: {
    select: { docType: true, documentNo: true, poNo: true, orderNo: true },
  },
} as const satisfies Prisma.DocumentSelect;

export type PackRow = Prisma.DocumentGetPayload<{ select: typeof ROW }>;

/** A refused file was never kept as a paper, and a deleted one is gone. */
const KEPT = {
  status: { notIn: ["DELETED", "REFUSED"] },
} as const satisfies Prisma.DocumentWhereInput;

/** Whose papers are looked for when it is not an order that names them. */
export type LooseWhere =
  | { readonly customerNo: string }
  | { readonly vendorNo: string }
  | { readonly cameIn: Period };

/**
 * The stored documents of an audit pack (P-94, ADR 0131). What an order holds
 * is found by the order, whoever stored it, so the pack can say that a paper is
 * there and not in it. Every other paper is found within the caller's scope.
 */
@Injectable()
export class DocumentPackRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** The papers that these orders were made from or that were attached to them, oldest first. */
  async ofOrders(orderNos: readonly string[]): Promise<readonly PackRow[]> {
    if (orderNos.length === 0) return [];
    return this.find({ filing: { orderNo: { in: [...orderNos] } } });
  }

  /** The papers of a customer, a vendor or a time that hang on none of these orders. */
  async loose(
    actor: ScopeActor,
    where: LooseWhere,
    orderNos: readonly string[],
  ): Promise<readonly PackRow[]> {
    return this.find({
      AND: [
        {
          dedupeScope: actor.demo
            ? dedupeScopeOf(actor)
            : { startsWith: STAFF_SCOPE },
        },
        {
          // Not one NOT over the three: a paper of no order has no number to
          // compare, and SQL answers that with neither yes nor no.
          OR: [
            { filing: { is: null } },
            { filing: { orderNo: null } },
            { filing: { orderNo: { notIn: [...orderNos] } } },
          ],
        },
        conditionOf(where),
      ],
    });
  }

  /** The orders that a paper came in for within this time. */
  async ordersWithPapers({ from, to }: Period): Promise<readonly string[]> {
    const rows = await this.database.client.documentFiling.findMany({
      where: {
        orderNo: { not: null },
        document: { ...KEPT, createdAt: { gte: from, lt: to } },
      },
      distinct: ["orderNo"],
      select: { orderNo: true },
    });
    return rows.flatMap(({ orderNo }) => (orderNo === null ? [] : [orderNo]));
  }

  private find(where: Prisma.DocumentWhereInput): Promise<PackRow[]> {
    return this.database.client.document.findMany({
      where: { AND: [KEPT, where] },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: ROW,
    });
  }
}

function conditionOf(where: LooseWhere): Prisma.DocumentWhereInput {
  if ("customerNo" in where) {
    return { filing: { customerNo: where.customerNo } };
  }
  // A vendor is the one a person named on the paper (ADR 0113), never a name that was read.
  if ("vendorNo" in where) return { payee: { vendorNo: where.vendorNo } };
  return { createdAt: { gte: where.cameIn.from, lt: where.cameIn.to } };
}
