import { STOCK_COVER_STATES } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import type {
  NewSprDraft,
  SprAsk,
  StockAtSave,
} from "../../src/modules/sprs/domain/spr-draft.js";
import {
  MAX_STORED_SPRS,
  SprRepository,
} from "../../src/modules/sprs/spr.repository.js";
import { resetTestData } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

const ask: SprAsk = {
  itemNo: "I-0001",
  vendorNo: "V-0001",
  quantity: "150.500",
  unitCost: "12.3",
  reason: "",
  needBy: "2000-01-01",
};
const stock: StockAtSave = {
  inventory: "84.2500",
  qtyOnSalesOrder: "30",
  qtyOnPurchOrder: "0",
  sold3m: "126",
  cover: "lasts",
  readAt: new Date("2027-01-01T03:00:00.123Z"),
};
const numberOf = (serial: number): string =>
  `SPR-20270101-${String(serial).padStart(4, "0")}`;

/** The one place that reads and writes the table of SPRs (P-60, ADR 0140). */
describe("the repository of stored SPRs", () => {
  let t: TestContext;
  let sprs: SprRepository;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
    sprs = t.app.get(SprRepository, { strict: false });
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  const insert = (serial: number, over: Partial<NewSprDraft> = {}) =>
    sprs.insert({
      ...ask,
      stock,
      recordNo: numberOf(serial),
      createdBy: "00000000-0000-4000-8000-000000000001",
      ...over,
    });
  const stored = async (serial: number) =>
    (await sprs.findByNo(numberOf(serial)))?.stored;
  const numbers = async (of?: { itemNo: string }) =>
    (await sprs.listAll(of)).map((draft) => draft.stored.recordNo);

  it("gives back what was saved, with every figure as Business Central writes it", async () => {
    await insert(1);
    expect(await stored(1)).toMatchObject({
      ...ask,
      recordNo: numberOf(1),
      captureState: "draft",
      version: 1,
      quantity: "150.5",
      unitCost: "12.30",
      stock: { ...stock, inventory: "84.25" },
    });
    expect(await stored(2)).toBeUndefined();
  });

  it("keeps each state of the cover, and no sales only for the one that nobody could read", async () => {
    for (const [at, cover] of STOCK_COVER_STATES.entries()) {
      const sold3m = cover === "unread" ? null : "126";
      await insert(10 + at, { stock: { ...stock, cover, sold3m } });
      expect((await stored(10 + at))?.stock).toMatchObject({ cover, sold3m });
    }
  });

  it("writes over the version that was read and no other, and over nothing that is void", async () => {
    await insert(20);
    await insert(21);
    const changed = { ...ask, reason: "Two months of stock are left" };
    expect(await sprs.update(numberOf(20), 1, changed, stock)).toBe(true);
    expect(await sprs.update(numberOf(20), 1, ask, stock)).toBe(false);
    expect(await sprs.markVoid(numberOf(20), 1)).toBe(false);
    expect(await stored(20)).toMatchObject({
      captureState: "draft",
      version: 2,
      reason: changed.reason,
    });
    expect(await sprs.markVoid(numberOf(20), 2)).toBe(true);
    expect(await sprs.update(numberOf(20), 3, ask, stock)).toBe(false);
    expect(await sprs.markVoid(numberOf(20), 3)).toBe(false);
    expect(await stored(20)).toMatchObject({
      captureState: "void",
      version: 3,
      reason: changed.reason,
    });
    // The one beside it stays as it was.
    expect(await stored(21)).toMatchObject({
      captureState: "draft",
      version: 1,
      reason: "",
    });
  });

  it("hands on every one by its number, or those of one item, and never a part of them", async () => {
    await insert(31, { itemNo: "I-0002" });
    await insert(30, { itemNo: "I-0002" });
    expect(await numbers({ itemNo: "I-0002" })).toEqual([30, 31].map(numberOf));
    const all = await numbers();
    expect(all).toEqual([...all].sort());
    expect(all).toEqual(expect.arrayContaining([1, 20, 31].map(numberOf)));

    const { sold3m, inventory, qtyOnSalesOrder, qtyOnPurchOrder } = stock;
    await t.app.get(Database, { strict: false }).client.spr.createMany({
      data: Array.from({ length: MAX_STORED_SPRS - all.length }, (_, at) => ({
        recordNo: numberOf(100 + at),
        itemNo: "I-0003",
        vendorNo: "V-0001",
        quantity: "1",
        unitCost: "1",
        reason: "",
        inventory,
        qtyOnSalesOrder,
        qtyOnPurchOrder,
        sold3m,
        stockCover: "LASTS" as const,
        stockReadAt: stock.readAt,
        createdBy: "00000000-0000-4000-8000-000000000001",
      })),
    });
    expect(await numbers()).toHaveLength(MAX_STORED_SPRS);
    await insert(9000);
    await expect(sprs.listAll()).rejects.toThrow("More than 2000 stored SPRs");
    expect(await numbers({ itemNo: "I-0002" })).toHaveLength(2);
  });
});
