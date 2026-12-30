import { maskedFieldSchema, type Role } from "@orderpilot/shared";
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
 * #291, the exceptions queue: a price check's expected, found and difference
 * values are money, so they follow the selling price's rule, as an order's
 * value does on the Orders page and in the tracker, masked with the role of
 * the person asking. A quantity or a date is shown to every role that reads
 * the queue. The answers are read as the contract is once masked, so a plain
 * value fails to parse: that failure is the leak. The tracker list is part 1;
 * the timeline's checks are part 3.
 */
describe("the exceptions queue's values, masked by the caller's role (#291)", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const as = (role: Role): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  const NO_PRICES = ["WAREHOUSE", "LOGISTICS"] as const;
  const PRICES = [
    "SUPPORT",
    "FINANCE",
    "MANAGEMENT",
    "APPROVER",
    "AUDITOR",
  ] as const;
  const PRICE_RULE = "mock.sample-price";
  /** The sample checks whose values are a count of units or a date. */
  const PLAIN_RULES = ["mock.sample-quantity", "mock.sample-awb-due"];
  const VALUES = ["expected", "actual", "difference"] as const;
  // Every state, and the most a page holds: one answer is the whole queue, so
  // no row escapes the checks below.
  const QUEUE = `${API}/exceptions?state=ALL&pageSize=200`;
  const ADMIN_READS = `${API}/governance/matrix/SYSTEM_ADMIN/permissions/exceptions.read`;
  const HIDDEN = { masked: true, value: null, reason: "price" };

  const pageSchema = z.object({
    data: z.array(
      z.object({
        id: z.string(),
        ruleId: z.string(),
        summary: z.string(),
        fixBy: z.string(),
        expected: maskedFieldSchema,
        actual: maskedFieldSchema,
        difference: maskedFieldSchema,
      }),
    ),
    meta: z.object({ total: z.int(), samples: z.int() }),
  });
  type Row = z.infer<typeof pageSchema>["data"][number];

  /** The figures found in a text, as a figure on its own, never inside a longer number. */
  const figuresIn = (text: string, figures: readonly string[]): string[] =>
    figures.filter((figure) =>
      new RegExp(`(?<![\\d.,])${figure.replace(/\./g, "\\.")}(?!\\d)`).test(
        text,
      ),
    );

  async function queueOf(role: Role, query = "") {
    const res = await call(t, as(role), "get", `${QUEUE}${query}`);
    expect(res.status, `${role} ${query}`).toBe(200);
    const page = pageSchema.parse(res.body);
    expect(page.data, `${role} gets the whole queue`).toHaveLength(
      page.meta.total,
    );
    return { res, rows: page.data, meta: page.meta };
  }

  const priceRows = (rows: readonly Row[]) =>
    rows.filter((row) => row.ruleId === PRICE_RULE);

  /** Every money figure Support is shown in a price check: none may reach a masked answer. */
  async function priceFigures(): Promise<string[]> {
    const { rows } = await queueOf("SUPPORT");
    const figures = priceRows(rows).flatMap((row) =>
      VALUES.flatMap((name) => row[name].value?.match(/\d+\.\d{2}/g) ?? []),
    );
    return [...new Set(figures)];
  }

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of [...PRICES, ...NO_PRICES] as const) {
      sessions.set(role, await demoSignIn(t, role));
    }
    sessions.set("SYSTEM_ADMIN", await adminByPassword(t));
  });
  afterAll(async () => {
    await t.close();
  });

  for (const role of NO_PRICES) {
    it(`gives ${role} a price check's values masked with the reason, and no price figure anywhere in the answer`, async () => {
      const figures = await priceFigures();
      expect(
        figures.length,
        "the sample price check has figures",
      ).toBeGreaterThan(1);
      const { res, rows } = await queueOf(role);
      expect(priceRows(rows).length).toBeGreaterThan(0);
      for (const row of priceRows(rows)) {
        for (const name of VALUES) {
          expect(row[name], `${row.id} ${name}`).toMatchObject(HIDDEN);
        }
      }
      expect(figuresIn(res.text, figures)).toEqual([]);
    });
  }

  it("shows every role a quantity and a shipping date, which are not money", async () => {
    const support = await queueOf("SUPPORT");
    for (const role of [...NO_PRICES, "SUPPORT"] as const) {
      const { rows } = await queueOf(role);
      const plain = rows.filter((row) => PLAIN_RULES.includes(row.ruleId));
      expect(new Set(plain.map((row) => row.ruleId)), role).toEqual(
        new Set(PLAIN_RULES),
      );
      for (const row of plain) {
        for (const name of VALUES) {
          expect(row[name], `${role} ${row.id} ${name}`).toMatchObject({
            field: `exception.${name}`,
            masked: false,
          });
          expect(row[name].value, `${role} ${row.id} ${name}`).toBe(
            support.rows.find((one) => one.id === row.id)?.[name].value,
          );
        }
      }
    }
  });

  it("masks the values for the System admin too, once the matrix lets it read the queue", async () => {
    const grant = (granted: boolean) =>
      call(t, as("SYSTEM_ADMIN"), "put", ADMIN_READS, {
        csrf: true,
        body: { granted },
      });
    // Not in the default matrix, and not locked either: an administrator can
    // give its own role the queue, and must then get no figure from it.
    expect((await call(t, as("SYSTEM_ADMIN"), "get", QUEUE)).status).toBe(403);
    expect((await grant(true)).status).toBe(200);
    try {
      const figures = await priceFigures();
      const { res, rows } = await queueOf("SYSTEM_ADMIN");
      expect(priceRows(rows).length).toBeGreaterThan(0);
      for (const row of priceRows(rows)) {
        for (const name of VALUES) {
          expect(row[name], `${row.id} ${name}`).toMatchObject(HIDDEN);
        }
      }
      expect(figuresIn(res.text, figures)).toEqual([]);
    } finally {
      expect((await grant(false)).status).toBe(200);
    }
  });

  it("still shows a price check's values to the roles that work with pricing", async () => {
    for (const role of PRICES) {
      const { res, rows } = await queueOf(role);
      expect(priceRows(rows).length, role).toBeGreaterThan(0);
      for (const row of priceRows(rows)) {
        for (const name of VALUES) {
          expect(row[name].masked, `${role} ${row.id} ${name}`).toBe(false);
          expect(row[name].value, `${role} ${row.id} ${name}`).toMatch(
            /\d+\.\d{2}/,
          );
        }
      }
      // The scan finds every figure where one is sent, so its empty answer
      // for a masked role means the figures are not there.
      const figures = await priceFigures();
      expect(figuresIn(res.text, figures), role).toEqual(figures);
    }
  });

  it("words a price check's summary without its figures, for every role", async () => {
    const figures = await priceFigures();
    for (const role of ["SUPPORT", "WAREHOUSE"] as const) {
      const { rows } = await queueOf(role);
      for (const row of priceRows(rows)) {
        expect(figuresIn(row.summary, figures), `${role} ${row.id}`).toEqual(
          [],
        );
        expect(row.summary, `${role} ${row.id}`).toMatch(/^Item \S+: /);
      }
    }
  });

  it("masks with the role of the person asking, never the role that should fix it", async () => {
    // Support, Warehouse, then Support again from one app: nothing one answer
    // showed or masked is kept for the next.
    const support = await queueOf("SUPPORT");
    const warehouse = await queueOf("WAREHOUSE");
    const again = await queueOf("SUPPORT");
    const fixedBySupport = priceRows(warehouse.rows).filter(
      (row) => row.fixBy === "SUPPORT",
    );
    expect(
      fixedBySupport.length,
      "Support fixes the price check",
    ).toBeGreaterThan(0);
    for (const row of fixedBySupport) {
      expect(row.actual, row.id).toMatchObject(HIDDEN);
    }
    expect(again.rows).toEqual(support.rows);
  });

  it("finds a price check by its figure for a role that may see it, and finds nothing for one that may not", async () => {
    const figure = priceRows((await queueOf("SUPPORT")).rows)[0]?.actual.value;
    if (!figure) throw new Error("no price check in the sample data");
    const search = `&search=${encodeURIComponent(figure)}`;
    for (const role of ["SUPPORT", "FINANCE"] as const) {
      const { rows } = await queueOf(role, search);
      expect(priceRows(rows).length, role).toBeGreaterThan(0);
    }
    for (const role of NO_PRICES) {
      const { res, rows } = await queueOf(role, search);
      // A count would give the figure away as surely as the row would.
      expect(rows, role).toEqual([]);
      expect(figuresIn(res.text, [figure]), role).toEqual([]);
    }
  });

  it("counts no sample for a price the person asking may not see, whichever records they ask for", async () => {
    const figure = priceRows((await queueOf("SUPPORT")).rows)[0]?.actual.value;
    if (!figure) throw new Error("no price check in the sample data");
    const search = `&search=${encodeURIComponent(figure)}`;
    // The samples that match are named beside a list of stored records too
    // (#703), so that count must not say what the list does not.
    for (const source of ["", "&source=stored", "&source=sample"]) {
      const shown = await queueOf("SUPPORT", `${search}${source}`);
      expect(shown.meta.samples, `SUPPORT ${source}`).toBeGreaterThan(0);
      for (const role of NO_PRICES) {
        const { meta } = await queueOf(role, `${search}${source}`);
        expect(meta, `${role} ${source}`).toMatchObject({
          total: 0,
          samples: 0,
        });
      }
    }
  });

  it("tells every cache not to keep the answer, since it differs by who asks", async () => {
    for (const role of ["SUPPORT", "WAREHOUSE"] as const) {
      const { res } = await queueOf(role);
      expect(res.headers["cache-control"], role).toBe("no-store");
    }
  });
});
