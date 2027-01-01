import { Inject, Injectable } from "@nestjs/common";
import type { SprCaptureState, StockCoverState } from "@orderpilot/shared";
import { Database } from "../../database/database.js";
import type { Spr as Row } from "../../generated/prisma/client.js";
import type {
  SprCaptureState as RowCaptureState,
  SprStockCover,
} from "../../generated/prisma/enums.js";
import {
  SprDraft,
  type NewSprDraft,
  type SprAsk,
  type StockAtSave,
} from "./domain/spr-draft.js";

/**
 * The most stored SPRs that one read takes. The list puts them beside the
 * samples in memory, as the orders do (ADR 0046). Past this it needs a page in
 * SQL, so a read that hits it fails loudly and never cuts the list short.
 */
export const MAX_STORED_SPRS = 2000;

// The columns are upper case, as the other enums are. The contract is lower case.
const STATE_OF: Readonly<Record<RowCaptureState, SprCaptureState>> = {
  DRAFT: "draft",
  VOID: "void",
};
const COVER_OF: Readonly<Record<SprStockCover, StockCoverState>> = {
  LASTS: "lasts",
  OUT: "out",
  UNSOLD: "unsold",
  NEW: "new",
  UNREAD: "unread",
};
const COVER_COLUMN: Readonly<Record<StockCoverState, SprStockCover>> = {
  lasts: "LASTS",
  out: "OUT",
  unsold: "UNSOLD",
  new: "NEW",
  unread: "UNREAD",
};

function toDomain(row: Row): SprDraft {
  return new SprDraft({
    recordNo: row.recordNo,
    captureState: STATE_OF[row.captureState],
    itemNo: row.itemNo,
    vendorNo: row.vendorNo,
    // As Business Central writes a quantity: "745", and "12.5" for a part of one.
    quantity: row.quantity.toFixed(),
    unitCost: row.unitCost.toFixed(2),
    reason: row.reason,
    needBy: row.needBy?.toISOString().slice(0, 10) ?? null,
    stock: {
      inventory: row.inventory.toFixed(),
      qtyOnSalesOrder: row.qtyOnSalesOrder.toFixed(),
      qtyOnPurchOrder: row.qtyOnPurchOrder.toFixed(),
      sold3m: row.sold3m?.toFixed() ?? null,
      cover: COVER_OF[row.stockCover],
      readAt: row.stockReadAt,
    },
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

/** What every save writes: what is asked for, and the stock as it was read for it. */
const columnsOf = (ask: SprAsk, stock: StockAtSave) => ({
  itemNo: ask.itemNo,
  vendorNo: ask.vendorNo,
  quantity: ask.quantity,
  unitCost: ask.unitCost,
  reason: ask.reason,
  needBy: ask.needBy === null ? null : new Date(`${ask.needBy}T00:00:00.000Z`),
  inventory: stock.inventory,
  qtyOnSalesOrder: stock.qtyOnSalesOrder,
  qtyOnPurchOrder: stock.qtyOnPurchOrder,
  sold3m: stock.sold3m,
  stockCover: COVER_COLUMN[stock.cover],
  stockReadAt: stock.readAt,
});

/** The only place the table of SPRs is read or written. */
@Injectable()
export class SprRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  async insert(draft: NewSprDraft): Promise<void> {
    await this.database.client.spr.create({
      data: {
        recordNo: draft.recordNo,
        createdBy: draft.createdBy,
        ...columnsOf(draft, draft.stock),
      },
    });
  }

  /**
   * Saves a draft, but only if nobody saved it since the caller read
   * `expectedVersion`, and only while it is still a draft. False means that the
   * guard refused and nothing changed: the caller reads it again to say why.
   */
  async update(
    recordNo: string,
    expectedVersion: number,
    ask: SprAsk,
    stock: StockAtSave,
  ): Promise<boolean> {
    const { count } = await this.database.client.spr.updateMany({
      where: { recordNo, version: expectedVersion, captureState: "DRAFT" },
      data: { ...columnsOf(ask, stock), version: { increment: 1 } },
    });
    return count > 0;
  }

  /** Gives a draft up under the same guard as `update`. */
  async markVoid(recordNo: string, expectedVersion: number): Promise<boolean> {
    const { count } = await this.database.client.spr.updateMany({
      where: { recordNo, version: expectedVersion, captureState: "DRAFT" },
      data: { captureState: "VOID", version: { increment: 1 } },
    });
    return count > 0;
  }

  async findByNo(recordNo: string): Promise<SprDraft | null> {
    const row = await this.database.client.spr.findUnique({
      where: { recordNo },
    });
    return row && toDomain(row);
  }

  /** Every stored SPR, or those for one item, oldest number first. */
  async listAll({ itemNo }: { readonly itemNo?: string } = {}): Promise<
    readonly SprDraft[]
  > {
    const rows = await this.database.client.spr.findMany({
      ...(itemNo === undefined ? {} : { where: { itemNo } }),
      orderBy: { recordNo: "asc" },
      take: MAX_STORED_SPRS + 1,
    });
    if (rows.length > MAX_STORED_SPRS)
      throw new Error(
        `More than ${String(MAX_STORED_SPRS)} stored SPRs: the list needs a page in SQL before it can grow.`,
      );
    return rows.map(toDomain);
  }
}
