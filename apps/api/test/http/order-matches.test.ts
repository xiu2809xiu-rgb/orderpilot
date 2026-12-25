import {
  ROLES,
  orderMatchesPath,
  orderMatchesResponseSchema,
  type Role,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_POSSIBLE_MATCHES } from "../../src/modules/orders/domain/po-master-match.js";
import { SalesOrder } from "../../src/modules/orders/domain/sales-order.js";
import { SalesOrderRepository } from "../../src/modules/orders/sales-order.repository.js";
import { call, demoSignIn, type Browser } from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const CREATOR = "00000000-0000-4000-8000-000000000001";
const STORED_DRAFT = "SO-20261108-0011";
const STORED_VOID = "SO-20261108-0012";
const SAMPLE = "SO-0001";
const MONEY = /unitPrice|lineAmount|amount|price|cost/i;

describe("GET /orders/:orderNo/matches", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const dataset = syntheticDataset();
  const customer = dataset.customers[0];
  const item = dataset.items[0];
  if (!customer || !item) throw new Error("the set is empty");

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
    for (const [orderNo, captureState] of [
      [STORED_DRAFT, "draft"],
      [STORED_VOID, "void"],
    ] as const) {
      await t.app.get(SalesOrderRepository, { strict: false }).insert(
        new SalesOrder({
          orderNo,
          navisionNo: null,
          captureState,
          customerNo: customer.no,
          externalDocumentNo: `PO-${orderNo.slice(-4)}`,
          orderDate: "2026-11-08",
          shipmentDate: null,
          currencyCode: "USD",
          prepaymentPercent: "0.00",
          createdBy: CREATOR,
          lines: [
            {
              lineNo: 1,
              itemNo: item.no,
              description: item.description,
              quantity: "2",
              unitPrice: "12.50",
              qtyToShip: "2",
            },
          ],
        }),
      );
    }
  });
  afterAll(async () => {
    await t.close();
  });

  const as = (role: Role): Browser => {
    const browser = sessions.get(role);
    if (!browser) throw new Error(`no session for ${role}`);
    return browser;
  };
  const get = (role: Role, orderNo: string) =>
    call(t, as(role), "get", orderMatchesPath(orderNo));
  const matchesOf = async (role: Role, orderNo: string) => {
    const res = await get(role, orderNo);
    expect(res.status, res.text).toBe(200);
    return orderMatchesResponseSchema.parse(res.body).data;
  };

  it("GET /orders/:orderNo/matches answers 401 without a session", async () => {
    expect((await call(t, null, "get", orderMatchesPath(SAMPLE))).status).toBe(
      401,
    );
  });

  it("GET /orders/:orderNo/matches answers 403 for the system admin", async () => {
    expect((await get("SYSTEM_ADMIN", SAMPLE)).status).toBe(403);
    expect((await get("WAREHOUSE", SAMPLE)).status).toBe(200);
  });

  it("GET /orders/:orderNo/matches answers 404 for an unknown order", async () => {
    for (const no of ["NOPE-1", "SO-9999", "SO-20990101-0001"]) {
      const res = await get("SUPPORT", no);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ error: { code: "NOT_FOUND" } });
    }
  });

  it("GET /orders/from-document/matches is the seed route and refuses a non-uuid, not the matches", async () => {
    const res = await call(
      t,
      as("SUPPORT"),
      "get",
      "/api/v1/orders/from-document/matches",
    );
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
  });

  it("GET /orders/:orderNo/matches matches a stored order's customer and lines on their numbers", async () => {
    const data = await matchesOf("SUPPORT", STORED_DRAFT);
    expect(data.orderNo).toBe(STORED_DRAFT);
    expect(
      data.rows.map((r) => [r.kind, r.lineNo, r.printedNo, r.matchedNo]),
    ).toEqual([
      ["customer", null, customer.no, customer.no],
      ["item", 1, item.no, item.no],
    ]);
    expect(data.rows[0]?.matchedName).toBe(customer.name);
    expect(data.rows[1]?.matchedName).toBe(item.description);
  });

  it("GET /orders/:orderNo/matches matches a sample order and answers the same shape", async () => {
    const data = await matchesOf("SUPPORT", SAMPLE);
    const order = dataset.orders.find((o) => o.header.no === SAMPLE);
    expect(data.rows[0]?.kind).toBe("customer");
    expect(data.rows[0]?.matchedNo).toBe(order?.header.sellToCustomerNo);
    expect(data.rows.length).toBe((order?.lines.length ?? 0) + 1);
    for (const row of data.rows) expect(row.matchedNo).toBe(row.printedNo);
  });

  it("GET /orders/:orderNo/matches answers a draft and a void order", async () => {
    for (const no of [STORED_DRAFT, STORED_VOID]) {
      expect((await matchesOf("SUPPORT", no)).rows).toHaveLength(2);
    }
  });

  it("GET /orders/:orderNo/matches never lists the matched or printed number among a row's possibles", async () => {
    for (const no of [SAMPLE, STORED_DRAFT, "SO-0002", "SO-0003"]) {
      for (const row of (await matchesOf("SUPPORT", no)).rows) {
        const numbers = row.possibleMatches.map((p) => p.no);
        expect(numbers, no).not.toContain(row.printedNo);
        expect(numbers, no).not.toContain(row.matchedNo);
        expect(numbers.length).toBeLessThanOrEqual(MAX_POSSIBLE_MATCHES);
        for (const p of row.possibleMatches) expect(p.name).not.toBe("");
      }
    }
  });

  it("GET /orders/:orderNo/matches answers the same figures for a role whose prices are masked", async () => {
    for (const no of [SAMPLE, STORED_DRAFT]) {
      const seen = await get("SUPPORT", no);
      const masked = await get("WAREHOUSE", no);
      expect(masked.status).toBe(200);
      expect(masked.body).toEqual(seen.body);
      for (const row of orderMatchesResponseSchema.parse(masked.body).data
        .rows) {
        for (const key of Object.keys(row)) expect(key).not.toMatch(MONEY);
      }
    }
  });
});
