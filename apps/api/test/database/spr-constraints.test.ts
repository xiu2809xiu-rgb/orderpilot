import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

const PERSON = "00000000-0000-4000-8000-000000000001";

/** A draft's row as a save writes it. A test overrides what it is about. */
const BASE: Record<string, unknown> = {
  itemNo: "I-0001",
  vendorNo: "V-0001",
  quantity: "150",
  unitCost: "12.34",
  reason: "",
  inventory: "84",
  qtyOnSalesOrder: "30",
  qtyOnPurchOrder: "20",
  sold3m: "126",
  stockCover: "LASTS",
  stockReadAt: new Date(),
  createdBy: PERSON,
  updatedAt: new Date(),
};

/** What the table refuses by itself, whoever writes to it (P-60, ADR 0140). */
describe("the table of SPRs", () => {
  let client: pg.Client;
  let numbers = 0;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
    await resetTestData();
  });

  async function insert(
    overrides: Record<string, unknown> = {},
  ): Promise<string> {
    const recordNo = `SPR-20270101-${String((numbers += 1)).padStart(4, "0")}`;
    const row = { id: randomUUID(), recordNo, ...BASE, ...overrides };
    const columns = Object.keys(row);
    const names = columns.map((column) => `"${column}"`).join(", ");
    const marks = columns.map((_, i) => `$${String(i + 1)}`).join(", ");
    await client.query(
      `INSERT INTO "Spr" (${names}) VALUES (${marks})`,
      Object.values(row),
    );
    return recordNo;
  }

  it("takes an item that sold nothing, and one whose sales nobody could read", async () => {
    await insert({ stockCover: "UNSOLD", sold3m: "0" });
    await insert({ stockCover: "UNREAD", sold3m: null });
  });

  it.each(["LASTS", "OUT", "UNSOLD", "NEW"])(
    "refuses a row that is %s and does not say what was sold",
    async (stockCover) => {
      await expect(insert({ stockCover, sold3m: null })).rejects.toThrow(
        /Spr_sold3m_check/,
      );
    },
  );

  it("refuses sales beside the word that nobody could read them", async () => {
    await expect(
      insert({ stockCover: "UNREAD", sold3m: "126" }),
    ).rejects.toThrow(/Spr_sold3m_check/);
  });

  it("refuses a quantity or a cost of nothing or less, and version 0", async () => {
    for (const none of ["0", "-1"]) {
      await expect(insert({ quantity: none })).rejects.toThrow(
        /Spr_quantity_check/,
      );
      await expect(insert({ unitCost: none })).rejects.toThrow(
        /Spr_unitCost_check/,
      );
    }
    await expect(insert({ version: 0 })).rejects.toThrow(/Spr_version_check/);
  });

  it("gives a number to one SPR only", async () => {
    const recordNo = await insert();
    await expect(insert({ recordNo })).rejects.toThrow(/Spr_recordNo_key/);
  });
});
