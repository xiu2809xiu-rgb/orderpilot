import {
  ROLES,
  SPR_STATES,
  sprListSchema,
  type Role,
  type SprList,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  API,
  adminByPassword,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const S = `${API}/sprs`;
const SAMPLES = syntheticDataset().sprs;
const WAITING = SAMPLES.filter(({ status }) => status === "submitted");

// Written out, so a change of who reads SPRs, or a cost, has to change them here too.
const SEES_AMOUNTS: readonly Role[] = [
  "PRODUCT_MANAGER",
  "APPROVER",
  "MANAGEMENT",
];
const NO_AMOUNTS: readonly Role[] = ["SUPPORT", "AUDITOR"];
const NO_ENTRY: readonly Role[] = [
  "WAREHOUSE",
  "FINANCE",
  "LOGISTICS",
  "SYSTEM_ADMIN",
];
const HIDDEN = {
  field: "item.unitCost",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};

/** Every SPR with one role's eyes (#155, ADR 0135). Where each stands is in `sprs-standing.test.ts`. */
describe("GET /sprs: who gets the list, and what of it", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const as = (role: Role): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  const get = (role: Role, query = "") =>
    call(t, as(role), "get", `${S}${query}`);
  const list = async (role: Role, query = "?pageSize=200") => {
    const res = await get(role, query);
    expect(res.status, `${role} ${query}`).toBe(200);
    return sprListSchema.parse(res.body);
  };
  const numbersOf = ({ data }: SprList) => data.map(({ recordNo }) => recordNo);
  const grant = async (role: Role, granted: boolean) => {
    const res = await call(
      t,
      as("SYSTEM_ADMIN"),
      "put",
      `${API}/governance/matrix/${role}/permissions/spr.read`,
      { csrf: true, body: { granted } },
    );
    expect(res.status, role).toBe(200);
  };

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
    // Only a sign-in by password may change the roles.
    sessions.set("SYSTEM_ADMIN", await adminByPassword(t));
  });
  afterAll(async () => {
    await t.close();
  });

  it("answers 401 with no session", async () => {
    const res = await call(t, null, "get", S);
    expect(res.status).toBe(401);
    expect(res.text).not.toContain("SPR-");
  });

  it("gives every SPR to the five roles that read them, and nothing to the other four", async () => {
    expect([...SEES_AMOUNTS, ...NO_AMOUNTS, ...NO_ENTRY].toSorted()).toEqual(
      ROLES.toSorted(),
    );
    for (const role of [...SEES_AMOUNTS, ...NO_AMOUNTS]) {
      expect(numbersOf(await list(role)).toSorted(), role).toEqual(
        SAMPLES.map(({ recordNo }) => recordNo).toSorted(),
      );
    }
    for (const role of NO_ENTRY) {
      const res = await get(role);
      expect(res.status, role).toBe(403);
      expect(res.body, role).toMatchObject({ error: { code: "FORBIDDEN" } });
      expect(res.text, role).not.toContain("SPR-");
    }
  });

  it("refuses a query it does not know with the validation envelope", async () => {
    for (const query of [
      "?pageSize=500",
      "?page=0",
      "?state=decided",
      "?source=mock",
      "?sort=unitCost",
      "?direction=sideways",
      `?brand=${"x".repeat(61)}`,
      `?search=${"x".repeat(101)}`,
    ]) {
      const res = await get("PRODUCT_MANAGER", query);
      expect(res.status, query).toBe(400);
      expect(res.body, query).toMatchObject({
        error: { code: "VALIDATION_FAILED" },
      });
    }
  });

  it("hides the amount from a role that sees no cost, and only that", async () => {
    const plain = await list("PRODUCT_MANAGER");
    const amounts = new Map(SAMPLES.map((spr) => [spr.recordNo, spr.amount]));
    for (const { recordNo, amount } of plain.data) {
      expect(amount.masked, recordNo).toBe(false);
      expect(amount.value, recordNo).toBe(amounts.get(recordNo));
    }
    for (const role of SEES_AMOUNTS)
      expect(await list(role), role).toEqual(plain);
    // The rows are the same cell by cell but for that one, so nothing else in
    // them can carry the figure.
    const masked = {
      ...plain,
      data: plain.data.map((row) => ({ ...row, amount: HIDDEN })),
    };
    for (const role of NO_AMOUNTS)
      expect(await list(role), role).toEqual(masked);
  });

  it("sends no unit cost to anyone", async () => {
    for (const role of [...SEES_AMOUNTS, ...NO_AMOUNTS]) {
      const { body, headers } = await get(role, "?pageSize=1");
      const { data } = body as { data: object[] };
      expect(Object.keys(data[0] ?? {}).toSorted(), role).toEqual([
        "amount",
        "currencyCode",
        "held",
        "item",
        "needBy",
        "purchaseOrderNo",
        "quantity",
        "recordNo",
        "requestedAt",
        "requestedBy",
        "source",
        "state",
        "vendor",
      ]);
      // A copy that is kept for one person must never be shown to another.
      expect(headers["cache-control"], role).toBe("no-store");
    }
  });

  it("gives a hidden amount away by no sort and no search", async () => {
    const rising = await list(
      "PRODUCT_MANAGER",
      "?pageSize=200&sort=amount&direction=asc",
    );
    const values = rising.data.map(({ amount }) => Number(amount.value));
    expect(values).toEqual(values.toSorted((a, b) => a - b));
    for (const role of NO_AMOUNTS) {
      const unsorted = await list(role);
      expect(numbersOf(unsorted), role).not.toEqual(numbersOf(rising));
      for (const direction of ["asc", "desc"]) {
        expect(
          await list(role, `?pageSize=200&sort=amount&direction=${direction}`),
          `${role} ${direction}`,
        ).toEqual(unsorted);
      }
      for (const { amount, unitCost } of WAITING) {
        for (const figure of [amount, unitCost]) {
          const { meta } = await list(role, `?search=${figure}`);
          expect(meta.total, `${role} ${figure}`).toBe(0);
        }
      }
    }
  });

  it("filters, sorts and pages, and says that every row is a sample", async () => {
    const waiting = await list("APPROVER", "?state=with-approvers&pageSize=3");
    expect(waiting.data).toHaveLength(3);
    expect(waiting.data.map(({ state }) => state)).toEqual(
      Array.from({ length: 3 }, () => "with-approvers"),
    );
    expect(waiting.data.map(({ source }) => source)).toEqual(
      Array.from({ length: 3 }, () => "sample"),
    );
    expect(waiting.meta).toEqual({
      page: 1,
      pageSize: 3,
      total: WAITING.length,
      samples: WAITING.length,
      mock: true,
    });
    const next = await list(
      "APPROVER",
      "?state=with-approvers&pageSize=3&page=2",
    );
    expect(numbersOf(next)).not.toEqual(numbersOf(waiting));
    const byNumber = await list(
      "APPROVER",
      "?pageSize=200&sort=recordNo&direction=desc",
    );
    expect(numbersOf(byNumber)).toEqual(
      SAMPLES.map(({ recordNo }) => recordNo)
        .toSorted()
        .reverse(),
    );
    let all = 0;
    for (const state of SPR_STATES)
      all += (await list("APPROVER", `?state=${state}`)).meta.total;
    expect(all).toBe(SAMPLES.length);
  });

  it("counts for the menu what is stored, and names the samples beside it", async () => {
    const { data, meta } = await list(
      "APPROVER",
      "?state=with-approvers&source=stored&pageSize=1",
    );
    expect(data).toEqual([]);
    expect(meta).toEqual({
      page: 1,
      pageSize: 1,
      total: 0,
      samples: WAITING.length,
      mock: false,
    });
  });

  it("follows the matrix: a role that gets the permission sees what its costs allow, one that loses it sees nothing", async () => {
    await grant("FINANCE", true);
    await grant("WAREHOUSE", true);
    await grant("SUPPORT", false);
    try {
      expect((await list("FINANCE")).data[0]?.amount.masked).toBe(false);
      expect(await list("WAREHOUSE")).toEqual(await list("AUDITOR"));
      expect((await get("SUPPORT")).status).toBe(403);
    } finally {
      await grant("FINANCE", false);
      await grant("WAREHOUSE", false);
      await grant("SUPPORT", true);
    }
    expect((await get("FINANCE")).status).toBe(403);
    expect((await get("SUPPORT")).status).toBe(200);
  });
});
