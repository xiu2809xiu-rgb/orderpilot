import {
  compareDecimal,
  maskedFieldSchema,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  API,
  adminByPassword,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

/**
 * #291, the tracker list: an order's value follows the selling price's rule,
 * as it does on the Orders page and on a task (#275), masked with the role of
 * the person asking. The answers are read as the contract is once they are
 * masked, so a plain figure fails to parse: that failure is the leak. The
 * timeline's checks and the exceptions queue are #291's other two parts.
 */
describe("the tracker list's order values, masked by the caller's role (#291)", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const as = (role: Role): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  const NO_PRICES = ["WAREHOUSE", "LOGISTICS"] as const;
  const PRICES = ["SUPPORT", "FINANCE", "MANAGEMENT"] as const;
  // The most a page holds, and more than the tracker's orders: one answer is
  // the whole list, so no row escapes the checks below.
  const LIST = `${API}/tracker/orders?pageSize=200`;
  const ADMIN_READS = `${API}/governance/matrix/SYSTEM_ADMIN/permissions/tracker.read`;
  const HIDDEN = { masked: true, value: null, reason: "price" };

  const pageSchema = z.object({
    data: z.array(
      z.object({
        orderNo: z.string(),
        ownerRole: z.string(),
        amount: maskedFieldSchema.optional(),
      }),
    ),
    meta: z.object({ total: z.int() }),
  });
  const orderSchema = z.object({
    data: z.object({ amount: maskedFieldSchema }),
  });

  /** "8600.36" as the screens write it too, "8,600.36". */
  const grouped = (value: string): string => {
    const [whole = "", cents = ""] = value.split(".");
    return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
  };
  /** The figures found in a text, as a figure on its own, never inside a longer number. */
  const figuresIn = (text: string, figures: readonly string[]): string[] =>
    figures.filter((figure) =>
      [figure, grouped(figure)].some((form) =>
        new RegExp(`(?<![\\d.,])${form.replace(/[.,]/g, "\\$&")}(?!\\d)`).test(
          text,
        ),
      ),
    );

  async function listOf(role: Role, query = "") {
    const res = await call(t, as(role), "get", `${LIST}${query}`);
    expect(res.status, `${role} ${query}`).toBe(200);
    const page = pageSchema.parse(res.body);
    expect(page.data, `${role} gets the whole list`).toHaveLength(
      page.meta.total,
    );
    return { res, rows: page.data };
  }

  const orderNos = (rows: readonly { orderNo: string }[]) =>
    rows.map((row) => row.orderNo);

  /** Every order value Support is shown: the figures no masked answer may hold. */
  async function orderValues(): Promise<string[]> {
    const { rows } = await listOf("SUPPORT");
    return rows.flatMap((row) => (row.amount?.value ? [row.amount.value] : []));
  }

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of [...PRICES, ...NO_PRICES, "SYSTEM_ADMIN"] as const) {
      sessions.set(role, await demoSignIn(t, role));
    }
    sessions.set("SYSTEM_ADMIN", await adminByPassword(t));
  });
  afterAll(async () => {
    await t.close();
  });

  for (const role of NO_PRICES) {
    it(`gives ${role} every order's value masked with the reason, and no value anywhere in the answer`, async () => {
      const values = await orderValues();
      expect(values.length).toBeGreaterThan(100);
      const { res, rows } = await listOf(role);
      expect(rows).toHaveLength(values.length);
      for (const row of rows) {
        expect(row.amount, row.orderNo).toMatchObject(HIDDEN);
      }
      expect(figuresIn(res.text, values)).toEqual([]);
    });
  }

  it("masks the values for the System admin too, once the matrix lets it read the tracker", async () => {
    const grant = (granted: boolean) =>
      call(t, as("SYSTEM_ADMIN"), "put", ADMIN_READS, {
        csrf: true,
        body: { granted },
      });
    // Not in the default matrix, and not locked either: an administrator can
    // give its own role the tracker, and must then get no figure from it.
    expect((await call(t, as("SYSTEM_ADMIN"), "get", LIST)).status).toBe(403);
    expect((await grant(true)).status).toBe(200);
    try {
      const values = await orderValues();
      const { res, rows } = await listOf("SYSTEM_ADMIN");
      expect(rows).toHaveLength(values.length);
      for (const row of rows) {
        expect(row.amount, row.orderNo).toMatchObject(HIDDEN);
      }
      expect(figuresIn(res.text, values)).toEqual([]);
    } finally {
      expect((await grant(false)).status).toBe(200);
    }
  });

  it("still shows the values to the roles that work with pricing", async () => {
    for (const role of PRICES) {
      const { res, rows } = await listOf(role);
      expect(rows.length, role).toBeGreaterThan(100);
      const values: string[] = [];
      for (const row of rows) {
        expect(row.amount?.masked, `${role} ${row.orderNo}`).toBe(false);
        expect(row.amount?.value, `${role} ${row.orderNo}`).toMatch(
          /^\d+\.\d{2}$/,
        );
        values.push(row.amount?.value ?? "");
      }
      // The scan finds every figure where one is sent, so its empty answer
      // for a masked role means the figures are not there.
      expect(figuresIn(res.text, values)).toEqual(values);
    }
  });

  it("masks with the role of the person asking, never the role that holds the order", async () => {
    // Support, Warehouse, then Support again from one app: nothing one answer
    // showed or masked is kept for the next.
    const support = await listOf("SUPPORT");
    const warehouse = await listOf("WAREHOUSE");
    const again = await listOf("SUPPORT");
    const heldWithoutPrices = support.rows.filter((row) =>
      NO_PRICES.some((role) => role === row.ownerRole),
    );
    expect(
      heldWithoutPrices.length,
      "Warehouse or Logistics holds some orders",
    ).toBeGreaterThan(0);
    for (const row of heldWithoutPrices) {
      expect(row.amount?.masked, row.orderNo).toBe(false);
    }
    const heldWithPrices = warehouse.rows.filter((row) =>
      PRICES.some((role) => role === row.ownerRole),
    );
    expect(
      heldWithPrices.length,
      "a role with prices holds some orders",
    ).toBeGreaterThan(0);
    for (const row of heldWithPrices) {
      expect(row.amount, row.orderNo).toMatchObject(HIDDEN);
    }
    expect(again.rows).toEqual(support.rows);
  });

  it("shows an order's value exactly as the Orders page shows it, hidden or not", async () => {
    for (const role of ["WAREHOUSE", "SUPPORT"] as const) {
      const row = (await listOf(role)).rows[0];
      expect(row, role).toBeDefined();
      const order = await call(
        t,
        as(role),
        "get",
        `${API}/orders/${row?.orderNo ?? "none"}`,
      );
      expect(order.status, role).toBe(200);
      expect(row?.amount, role).toEqual(
        orderSchema.parse(order.body).data.amount,
      );
    }
  });

  it("answers a sort by value from a role that cannot see it exactly as no sort, so no ranking leaks", async () => {
    // As the Orders list does (order-sorter.ts): asking for the hidden column
    // must not look different from asking for nothing.
    const plain = orderNos((await listOf("WAREHOUSE")).rows);
    const ranked = orderNos(
      (await listOf("SUPPORT", "&sort=amount&direction=asc")).rows,
    );
    expect(ranked, "the default order is not the value order").not.toEqual(
      plain,
    );
    for (const role of NO_PRICES) {
      for (const direction of ["asc", "desc"] as const) {
        const { rows } = await listOf(
          role,
          `&sort=amount&direction=${direction}`,
        );
        expect(orderNos(rows), `${role} ${direction}`).toEqual(plain);
      }
    }
  });

  it("sorts by value for a role that may see it", async () => {
    const valuesOf = async (direction: "asc" | "desc") =>
      (await listOf("SUPPORT", `&sort=amount&direction=${direction}`)).rows.map(
        (row) => row.amount?.value ?? "",
      );
    const up = await valuesOf("asc");
    expect(up).toEqual([...up].sort(compareDecimal));
    const down = await valuesOf("desc");
    expect(down).toEqual([...down].sort((a, b) => compareDecimal(b, a)));
  });

  it("tells every cache not to keep the answer, since it differs by who asks", async () => {
    for (const role of ["SUPPORT", "WAREHOUSE"] as const) {
      const { res } = await listOf(role);
      expect(res.headers["cache-control"], role).toBe("no-store");
    }
  });
});
