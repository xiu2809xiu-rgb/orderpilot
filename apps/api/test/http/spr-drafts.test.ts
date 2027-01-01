import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_REUSED_MESSAGE,
  ROLES,
  itemResponseSchema,
  multiplyDecimal,
  recordDay,
  roundToCents,
  sprDraftResponseSchema,
  sprListSchema,
  type Role,
  type SprDraftDetail,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { Database } from "../../src/database/database.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const S = `${API}/sprs`;
const NUMBER = /^SPR-\d{8}-\d{4}$/;
const STALE = "This SPR was changed by someone else. Reload it to see it.";
/** A cost that no item card has, so that a leak of it cannot be something else. */
const TYPED_COST = "7.77";
const HIDDEN = {
  field: "item.unitCost",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};
const OTHERS = ROLES.filter((role) => role !== "PRODUCT_MANAGER");

/** The drafts of SPRs (P-60, ADR 0140): who writes them, what they hold and what they refuse. */
describe("the drafts of SPRs over HTTP", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const dataset = syntheticDataset();
  const [item, otherItem] = dataset.items;
  const [vendor, otherVendor] = dataset.vendors;
  const [sample] = dataset.sprs;
  if (!item || !otherItem || !vendor || !otherVendor || !sample)
    throw new Error("the set is empty");

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
  });
  afterAll(async () => {
    await t.close();
  });

  const as = (role: Role): Browser => {
    const browser = sessions.get(role);
    if (!browser) throw new Error(`no session for ${role}`);
    return browser;
  };
  const client = () => t.app.get(Database, { strict: false }).client;
  const storedCount = () => client().spr.count();

  let keys = 0;
  const freshKey = () => `spr-drafts-${String((keys += 1))}`;
  const body = (over: Record<string, unknown> = {}) => ({
    itemNo: item.no,
    vendorNo: vendor.no,
    quantity: "150",
    reason: "Two months of stock are left",
    needBy: "2027-02-01",
    ...over,
  });
  const start = (
    role: Role,
    sent: object = body(),
    key = freshKey(),
    csrf = true,
  ) =>
    call(t, as(role), "post", S, { csrf, body: sent }).set(
      IDEMPOTENCY_KEY_HEADER,
      key,
    );
  const change = (role: Role, no: string, sent: object, csrf = true) =>
    call(t, as(role), "patch", `${S}/${no}`, { csrf, body: sent });
  const giveUp = (role: Role, no: string, sent: object, csrf = true) =>
    call(t, as(role), "post", `${S}/${no}/void`, { csrf, body: sent });
  const get = (role: Role, path: string) => call(t, as(role), "get", path);

  const detail = (res: { body: unknown }): SprDraftDetail =>
    sprDraftResponseSchema.parse(res.body).data;
  const create = async (
    over: Record<string, unknown> = {},
    role: Role = "PRODUCT_MANAGER",
  ) => {
    const res = await start(role, body(over));
    expect(res.status, res.text).toBe(201);
    return detail(res);
  };
  const read = async (no: string, role: Role = "PRODUCT_MANAGER") => {
    const res = await get(role, `${S}/${no}`);
    expect(res.status, res.text).toBe(200);
    return detail(res);
  };
  const errorOf = (res: { body: unknown }) =>
    (
      res.body as {
        error: {
          code: string;
          message: string;
          details: { path: string; message: string }[] | null;
        };
      }
    ).error;
  const serial = (no: string) => Number(no.slice(-4));

  describe("every route", () => {
    it("answers 401 with no session", async () => {
      for (const [method, path] of [
        ["get", `${S}/SPR-20270101-0001`],
        ["post", S],
        ["patch", `${S}/SPR-20270101-0001`],
        ["post", `${S}/SPR-20270101-0001/void`],
      ] as const) {
        const res = await call(t, null, method, path, {
          ...(method === "get" ? {} : { body: { a: 1 } }),
        });
        expect(res.status, `${method} ${path}`).toBe(401);
      }
    });

    it("lets nobody but the Product manager write, audits each refusal and writes nothing", async () => {
      const mine = await create();
      const before = await storedCount();
      const refusals = async () =>
        (await auditEvents(t)).filter(
          (event) => event.action === "auth.permission.refused",
        );
      const marked = (await refusals()).length;
      for (const role of OTHERS) {
        for (const run of [
          () => start(role),
          () => change(role, mine.recordNo, { version: 1, quantity: "1" }),
          () => giveUp(role, mine.recordNo, { version: 1, reason: "No." }),
        ]) {
          const res = await run();
          expect(res.status, `${role} ${res.text}`).toBe(403);
          expect(errorOf(res).code).toBe("FORBIDDEN");
        }
      }
      const written = (await refusals()).slice(marked);
      expect(written).toHaveLength(OTHERS.length * 3);
      for (const [at, { actor, changes }] of written.entries()) {
        expect(actor).toMatchObject({ role: OTHERS[Math.floor(at / 3)] });
        expect(changes).toMatchObject({ permission: "spr.raise" });
      }
      expect(await storedCount()).toBe(before);
      expect(await read(mine.recordNo)).toEqual(mine);
    });

    it("answers CSRF_INVALID without the header on every write, and writes nothing", async () => {
      const mine = await create();
      const before = await storedCount();
      for (const run of [
        () => start("PRODUCT_MANAGER", body(), freshKey(), false),
        () =>
          change(
            "PRODUCT_MANAGER",
            mine.recordNo,
            { version: 1, quantity: "1" },
            false,
          ),
        () =>
          giveUp(
            "PRODUCT_MANAGER",
            mine.recordNo,
            { version: 1, reason: "No." },
            false,
          ),
      ]) {
        const res = await run();
        expect(res.status, res.text).toBe(403);
        expect(errorOf(res).code).toBe("CSRF_INVALID");
      }
      expect(await storedCount()).toBe(before);
      expect(await read(mine.recordNo)).toEqual(mine);
    });

    it("answers 404 for an unknown number and for a sample, and 400 for what is no number", async () => {
      const routes = (no: string) => [
        get("PRODUCT_MANAGER", `${S}/${no}`),
        change("PRODUCT_MANAGER", no, { version: 1, quantity: "1" }),
        giveUp("PRODUCT_MANAGER", no, { version: 1, reason: "Wrong one." }),
      ];
      for (const no of ["SPR-20990101-0001", sample.recordNo])
        for (const res of await Promise.all(routes(no))) {
          expect(res.status, no).toBe(404);
          expect(errorOf(res).code).toBe("NOT_FOUND");
        }
      for (const res of await Promise.all(routes("SO-20270101-0001"))) {
        expect(res.status).toBe(400);
        expect(errorOf(res).code).toBe("VALIDATION_FAILED");
      }
    });

    it("is read by the roles that read SPRs, masked for two of them, and by no other", async () => {
      const mine = await create({ unitCost: TYPED_COST });
      for (const role of ["APPROVER", "MANAGEMENT"] as const)
        expect(await read(mine.recordNo, role), role).toEqual(mine);
      for (const role of ["SUPPORT", "AUDITOR"] as const)
        expect(await read(mine.recordNo, role), role).toEqual({
          ...mine,
          unitCost: HIDDEN,
          amount: HIDDEN,
        });
      for (const role of [
        "WAREHOUSE",
        "FINANCE",
        "LOGISTICS",
        "SYSTEM_ADMIN",
      ] as const)
        expect((await get(role, `${S}/${mine.recordNo}`)).status, role).toBe(
          403,
        );
    });

    it("keeps no copy of an answer on the way", async () => {
      const made = await start("PRODUCT_MANAGER");
      const { recordNo } = detail(made);
      const changed = await change("PRODUCT_MANAGER", recordNo, {
        version: 1,
        quantity: "2",
      });
      const gone = await giveUp("PRODUCT_MANAGER", recordNo, {
        version: 2,
        reason: "Not needed",
      });
      for (const res of [
        made,
        changed,
        gone,
        await get("PRODUCT_MANAGER", `${S}/${recordNo}`),
      ])
        expect(res.headers["cache-control"]).toBe("no-store");
    });
  });

  describe("what a save refuses", () => {
    it.each([
      ["an empty item number", { itemNo: " " }, "itemNo"],
      ["an item that does not exist", { itemNo: "I-NOPE" }, "itemNo"],
      ["an empty vendor number", { vendorNo: "" }, "vendorNo"],
      ["a vendor that does not exist", { vendorNo: "V-NOPE" }, "vendorNo"],
      ["a quantity of nothing", { quantity: "0" }, "quantity"],
      ["a quantity below zero", { quantity: "-5" }, "quantity"],
      ["a fourth decimal of a quantity", { quantity: "1.0001" }, "quantity"],
      ["a quantity that is no text", { quantity: 5 }, "quantity"],
      ["a cost of nothing", { unitCost: "0.00" }, "unitCost"],
      ["a third decimal of a cost", { unitCost: "1.005" }, "unitCost"],
      ["a reason of 501 letters", { reason: "x".repeat(501) }, "reason"],
      ["a day that does not exist", { needBy: "2027-02-30" }, "needBy"],
      ["a day in the year 0", { needBy: "0000-01-01" }, "needBy"],
      ["an empty day", { needBy: "" }, "needBy"],
    ])("%s, for a new draft and for a change", async (_, wrong, path) => {
      const mine = await create();
      const before = await storedCount();
      for (const res of [
        await start("PRODUCT_MANAGER", body(wrong)),
        await change("PRODUCT_MANAGER", mine.recordNo, {
          version: 1,
          ...wrong,
        }),
      ]) {
        expect(res.status, res.text).toBe(400);
        const error = errorOf(res);
        expect(error.code).toBe("VALIDATION_FAILED");
        expect(error.details?.map((issue) => issue.path)).toEqual([path]);
      }
      expect(await storedCount()).toBe(before);
      expect(await read(mine.recordNo)).toEqual(mine);
    });

    it("a change of nothing, one with no version, and giving up without a reason", async () => {
      const { recordNo } = await create();
      for (const res of [
        await change("PRODUCT_MANAGER", recordNo, { version: 1 }),
        await change("PRODUCT_MANAGER", recordNo, { quantity: "1" }),
        await giveUp("PRODUCT_MANAGER", recordNo, { version: 1 }),
        await giveUp("PRODUCT_MANAGER", recordNo, { version: 1, reason: "  " }),
      ]) {
        expect(res.status, res.text).toBe(400);
        expect(errorOf(res).code).toBe("VALIDATION_FAILED");
      }
      expect((await read(recordNo)).version).toBe(1);
    });
  });

  describe("starting one", () => {
    it("gives it today's next number and the item's cost, and asks nobody for it yet", async () => {
      const before = recordDay(new Date());
      const made = await create();
      const after = recordDay(new Date());
      expect(made.recordNo).toMatch(NUMBER);
      expect([before, after]).toContain(made.recordNo.slice(4, 12));
      expect(made).toMatchObject({
        state: "draft",
        item: { no: item.no, description: item.description },
        vendor: { no: vendor.no, name: vendor.name },
        quantity: "150",
        unitCost: { masked: false, value: item.unitCost },
        amount: {
          masked: false,
          value: roundToCents(multiplyDecimal("150", item.unitCost)),
        },
        currencyCode: "USD",
        reason: "Two months of stock are left",
        needBy: "2027-02-01",
        version: 1,
      });
      expect(await read(made.recordNo)).toEqual(made);
      // No order, no task and no record of the workflow comes with it.
      expect(
        await client().workflowRecord.count({
          where: { recordNo: made.recordNo },
        }),
      ).toBe(0);
      expect(
        await client().workflowTask.count({
          where: { recordNo: made.recordNo },
        }),
      ).toBe(0);
    });

    it("keeps the stock that master data has, and never a figure that was sent", async () => {
      const began = Date.now();
      const made = await create({
        inventory: "9999",
        qtyOnSalesOrder: "9999",
        qtyOnPurchOrder: "9999",
        sold3m: "9999",
        stock: { inventory: "9999", readAt: "2020-01-01T00:00:00.000Z" },
        recordNo: "SPR-20270101-9500",
        captureState: "void",
        version: 7,
        createdBy: as("SUPPORT").session.user.id,
      });
      const page = itemResponseSchema.parse(
        (await get("PRODUCT_MANAGER", `${API}/master-data/items/${item.no}`))
          .body,
      ).data;
      expect(made.stock).toMatchObject({
        inventory: page.inventory,
        qtyOnSalesOrder: page.qtyOnSalesOrder,
        qtyOnPurchOrder: page.qtyOnPurchOrder,
        availableStock: page.availableStock,
        cover: {
          state: page.cover.state,
          monthsOfCover: page.cover.monthsOfCover,
          runRate3m: page.cover.runRate3m,
        },
      });
      expect(Number(made.stock.cover.sold3m)).toBe(Number(page.cover.sold3m));
      expect(Date.parse(made.stock.readAt)).toBeGreaterThanOrEqual(began);
      expect(made).toMatchObject({ state: "draft", version: 1 });
      expect(made.recordNo).not.toBe("SPR-20270101-9500");
      const row = await client().spr.findUnique({
        where: { recordNo: made.recordNo },
      });
      expect(row?.createdBy).toBe(as("PRODUCT_MANAGER").session.user.id);
    });

    it("takes one without a reason and without a day, and part of a unit at a typed cost", async () => {
      const made = await create({
        quantity: "2.5",
        unitCost: TYPED_COST,
        reason: "  ",
        needBy: null,
      });
      expect(made).toMatchObject({
        quantity: "2.5",
        unitCost: { value: TYPED_COST },
        amount: { value: "19.43" },
        reason: "",
        needBy: null,
      });
    });

    it("stands in the list and on the item's page as a draft, with the Product manager since it was started", async () => {
      const made = await create({ itemNo: otherItem.no, needBy: null });
      const list = sprListSchema.parse(
        (await get("APPROVER", `${S}?state=draft&search=${made.recordNo}`))
          .body,
      );
      expect(list.data).toEqual([
        {
          recordNo: made.recordNo,
          source: "stored",
          state: "draft",
          held: { by: "PRODUCT_MANAGER", since: made.createdAt },
          item: made.item,
          vendor: made.vendor,
          quantity: made.quantity,
          amount: made.amount,
          currencyCode: "USD",
          requestedBy: null,
          requestedAt: null,
          needBy: null,
          purchaseOrderNo: null,
        },
      ]);
      const page = itemResponseSchema.parse(
        (
          await get(
            "PRODUCT_MANAGER",
            `${API}/master-data/items/${otherItem.no}`,
          )
        ).body,
      ).data;
      expect(
        page.sprs.filter(({ recordNo }) => recordNo === made.recordNo),
      ).toEqual([
        {
          recordNo: made.recordNo,
          navisionNo: null,
          purchaseOrderStatus: null,
          orderNo: null,
          state: "draft",
          quantity: "150",
          needBy: null,
          requestedBy: null,
        },
      ]);
    });
  });

  describe("pressing twice", () => {
    it("makes one draft with one key, one after the other and at one moment", async () => {
      const before = await storedCount();
      const key = freshKey();
      const sent = body({ unitCost: TYPED_COST });
      const first = await start("PRODUCT_MANAGER", sent, key);
      const again = await start("PRODUCT_MANAGER", sent, key);
      expect([first.status, again.status]).toEqual([201, 201]);
      expect(detail(again)).toEqual(detail(first));
      // A press that comes very late finds the draft as it is by then.
      const changed = await change("PRODUCT_MANAGER", detail(first).recordNo, {
        version: 1,
        quantity: "20",
      });
      expect(detail(await start("PRODUCT_MANAGER", sent, key))).toEqual(
        detail(changed),
      );
      const both = freshKey();
      const [one, two] = await Promise.all([
        start("PRODUCT_MANAGER", sent, both),
        start("PRODUCT_MANAGER", sent, both),
      ]);
      expect([one.status, two.status], `${one.text} ${two.text}`).toEqual([
        201, 201,
      ]);
      expect(detail(two)).toEqual(detail(one));
      expect(await storedCount()).toBe(before + 2);
      const numbers = [detail(first).recordNo, detail(one).recordNo];
      expect(
        (await auditEvents(t))
          .filter(
            ({ action, entityId }) =>
              action === "spr.created" && numbers.includes(entityId),
          )
          .map(({ entityId }) => entityId),
      ).toEqual(numbers);
      // What is kept for the second press is the number and nothing else.
      const kept = await client().workflowCommand.findMany({
        where: { key: { in: [key, both] } },
      });
      expect(kept.map(({ response }) => response)).toEqual(
        expect.arrayContaining(numbers.map((recordNo) => ({ recordNo }))),
      );
    });

    it("is refused with one key for two different drafts, and without a key that is one", async () => {
      const before = await storedCount();
      const key = freshKey();
      await start("PRODUCT_MANAGER", body(), key);
      const other = await start(
        "PRODUCT_MANAGER",
        body({ quantity: "151" }),
        key,
      );
      expect(other.status).toBe(409);
      expect(errorOf(other).message).toBe(IDEMPOTENCY_KEY_REUSED_MESSAGE);
      const none = await call(t, as("PRODUCT_MANAGER"), "post", S, {
        csrf: true,
        body: body(),
      });
      for (const res of [
        none,
        await start("PRODUCT_MANAGER", body(), "two words"),
      ]) {
        expect(res.status, res.text).toBe(400);
        expect(errorOf(res).code).toBe("VALIDATION_FAILED");
      }
      expect(await storedCount()).toBe(before + 1);
    });

    it("counts a key for one person: with the same one, somebody else starts a draft of their own", async () => {
      const permissions = t.app.get(RolePermissionRepository, {
        strict: false,
      });
      const key = freshKey();
      const mine = detail(await start("PRODUCT_MANAGER", body(), key));
      await permissions.grant("SUPPORT", "spr.raise");
      try {
        const theirs = await start("SUPPORT", body(), key);
        expect(theirs.status, theirs.text).toBe(201);
        expect(detail(theirs).recordNo).not.toBe(mine.recordNo);
      } finally {
        await permissions.revoke("SUPPORT", "spr.raise");
      }
    });
  });

  describe("the numbers", () => {
    it("are two for two drafts at one moment", async () => {
      const made = await Promise.all([create(), create(), create()]);
      const numbers = made.map(({ recordNo }) => recordNo);
      expect(new Set(numbers).size).toBe(3);
    });

    it("leave no gap behind a save that failed", async () => {
      const before = await storedCount();
      const last = await create();
      const broken = vi
        .spyOn(t.app.get(AuditService, { strict: false }), "record")
        .mockRejectedValueOnce(new Error("audit is down"));
      const key = freshKey();
      const res = await start("PRODUCT_MANAGER", body(), key);
      broken.mockRestore();
      expect(res.status).toBe(500);
      expect(await storedCount()).toBe(before + 1);
      // The same press again is no repeat of a save that never was.
      const next = detail(await start("PRODUCT_MANAGER", body(), key));
      expect(serial(next.recordNo)).toBe(serial(last.recordNo) + 1);
    });

    it("end before the samples' begin: after 9,000 in a day a save is refused in words", async () => {
      const { lastValue } = await client().recordCounter.findFirstOrThrow({
        where: { recordType: "SPR" },
        orderBy: { day: "desc" },
      });
      const DAY_MS = 86_400_000;
      // Tomorrow's too, in case the day turns while this runs.
      const days = [Date.now(), Date.now() + DAY_MS].map((at) =>
        recordDay(new Date(at)),
      );
      const setTo = async (value: number) => {
        for (const day of days)
          await client().recordCounter.upsert({
            where: { recordType_day: { recordType: "SPR", day } },
            create: { recordType: "SPR", day, lastValue: value },
            update: { lastValue: value },
          });
      };
      try {
        await setTo(8999);
        expect(serial((await create()).recordNo)).toBe(9000);
        const before = await storedCount();
        for (let press = 0; press < 2; press += 1) {
          const res = await start("PRODUCT_MANAGER");
          expect(res.status, res.text).toBe(409);
          expect(errorOf(res).message).toBe(
            "Every SPR number of today is taken. Save this draft tomorrow.",
          );
        }
        expect(await storedCount()).toBe(before);
        const counters = await client().recordCounter.findMany({
          where: { recordType: "SPR", day: { in: days } },
        });
        expect(Math.max(...counters.map((counter) => counter.lastValue))).toBe(
          9000,
        );
      } finally {
        await client().recordCounter.updateMany({
          where: { recordType: "SPR", day: { in: days.slice(0, 1) } },
          data: { lastValue },
        });
        await client().recordCounter.deleteMany({
          where: { recordType: "SPR", day: { in: days.slice(1) } },
        });
      }
    });
  });

  describe("changing one", () => {
    it("changes what is sent, keeps the rest, and reads the stock again", async () => {
      const mine = await create({ unitCost: TYPED_COST });
      const res = await change("PRODUCT_MANAGER", mine.recordNo, {
        version: 1,
        quantity: "20",
        needBy: null,
        inventory: "9999",
      });
      expect(res.status, res.text).toBe(200);
      const changed = detail(res);
      expect(changed).toEqual({
        ...mine,
        quantity: "20",
        amount: { ...mine.amount, value: "155.40" },
        needBy: null,
        version: 2,
        updatedAt: changed.updatedAt,
        stock: { ...mine.stock, readAt: changed.stock.readAt },
      });
      expect(changed.stock.readAt > mine.stock.readAt).toBe(true);
      expect(await read(mine.recordNo)).toEqual(changed);
    });

    it("takes the cost and the stock of another item, until somebody types a cost", async () => {
      const mine = await create({ unitCost: TYPED_COST });
      const moved = detail(
        await change("PRODUCT_MANAGER", mine.recordNo, {
          version: 1,
          itemNo: otherItem.no,
          vendorNo: otherVendor.no,
        }),
      );
      expect(moved).toMatchObject({
        item: { no: otherItem.no },
        vendor: { no: otherVendor.no, name: otherVendor.name },
        unitCost: { value: otherItem.unitCost },
        stock: { inventory: otherItem.inventory },
      });
      const typed = detail(
        await change("PRODUCT_MANAGER", mine.recordNo, {
          version: 2,
          unitCost: TYPED_COST,
        }),
      );
      expect(typed.unitCost.value).toBe(TYPED_COST);
    });

    it("tells the second of two people, whether they come later or at one moment", async () => {
      const { recordNo } = await create();
      const two = await Promise.all(
        ["11", "12"].map((quantity) =>
          change("PRODUCT_MANAGER", recordNo, { version: 1, quantity }),
        ),
      );
      expect(two.map(({ status }) => status).sort()).toEqual([200, 409]);
      const late = await change("PRODUCT_MANAGER", recordNo, {
        version: 1,
        quantity: "13",
      });
      const lateVoid = await giveUp("PRODUCT_MANAGER", recordNo, {
        version: 1,
        reason: "Not needed",
      });
      for (const res of [
        ...two.filter(({ status }) => status === 409),
        late,
        lateVoid,
      ]) {
        expect(res.status).toBe(409);
        expect(errorOf(res).message).toBe(STALE);
      }
      expect(await read(recordNo)).toMatchObject({
        state: "draft",
        version: 2,
      });
    });

    it("does nothing at all when it cannot write that down", async () => {
      const mine = await create();
      for (const write of [
        () =>
          change("PRODUCT_MANAGER", mine.recordNo, {
            version: 1,
            quantity: "20",
          }),
        () =>
          giveUp("PRODUCT_MANAGER", mine.recordNo, {
            version: 1,
            reason: "Not needed",
          }),
      ]) {
        const broken = vi
          .spyOn(t.app.get(AuditService, { strict: false }), "record")
          .mockRejectedValueOnce(new Error("audit is down"));
        expect((await write()).status).toBe(500);
        broken.mockRestore();
        expect(await read(mine.recordNo)).toEqual(mine);
      }
    });

    it("gives one up for good: it keeps its number, asks nobody, and nothing changes it again", async () => {
      const mine = await create();
      const res = await giveUp("PRODUCT_MANAGER", mine.recordNo, {
        version: 1,
        reason: "Ordered twice",
      });
      expect(res.status, res.text).toBe(200);
      const gone = detail(res);
      expect(gone).toEqual({
        ...mine,
        state: "void",
        version: 2,
        updatedAt: gone.updatedAt,
      });
      for (const again of [
        await change("PRODUCT_MANAGER", mine.recordNo, {
          version: 2,
          quantity: "1",
        }),
        await giveUp("PRODUCT_MANAGER", mine.recordNo, {
          version: 2,
          reason: "Again",
        }),
      ]) {
        expect(again.status).toBe(409);
        expect(errorOf(again).message).toBe(
          `SPR ${mine.recordNo} is void, so it cannot be changed. Only a draft can.`,
        );
      }
      expect(await read(mine.recordNo)).toEqual(gone);
      const [row] = sprListSchema.parse(
        (await get("APPROVER", `${S}?search=${mine.recordNo}`)).body,
      ).data;
      expect(row).toMatchObject({ state: "void", held: null });
      const page = itemResponseSchema.parse(
        (await get("PRODUCT_MANAGER", `${API}/master-data/items/${item.no}`))
          .body,
      ).data;
      expect(page.sprs.map(({ recordNo }) => recordNo)).not.toContain(
        mine.recordNo,
      );
    });
  });

  describe("money", () => {
    const permissions = () =>
      t.app.get(RolePermissionRepository, { strict: false });
    beforeAll(async () => {
      await permissions().grant("SUPPORT", "spr.raise");
    });
    afterAll(async () => {
      await permissions().revoke("SUPPORT", "spr.raise");
    });

    it("is refused from a role that may not see a cost, and its draft takes the card's", async () => {
      const before = await storedCount();
      const sent = await start("SUPPORT", body({ unitCost: TYPED_COST }));
      expect(sent.status).toBe(400);
      expect(errorOf(sent).details).toEqual([
        { path: "unitCost", message: "Your role does not set costs." },
      ]);
      expect(await storedCount()).toBe(before);
      const made = await create({}, "SUPPORT");
      expect(made).toMatchObject({ unitCost: HIDDEN, amount: HIDDEN });
      expect((await read(made.recordNo)).unitCost.value).toBe(item.unitCost);
    });

    it("stays as it was typed when such a role changes the rest, which never shows it", async () => {
      const mine = await create({ unitCost: TYPED_COST });
      const sent = await change("SUPPORT", mine.recordNo, {
        version: 1,
        unitCost: "1.00",
      });
      expect(sent.status).toBe(400);
      const res = await change("SUPPORT", mine.recordNo, {
        version: 1,
        quantity: "2",
      });
      expect(res.status, res.text).toBe(200);
      expect(detail(res)).toMatchObject({
        quantity: "2",
        unitCost: HIDDEN,
        amount: HIDDEN,
      });
      expect(await read(mine.recordNo)).toMatchObject({
        unitCost: { value: TYPED_COST },
        amount: { value: "15.54" },
      });
    });

    it("is in no audit event and no log line, and the record's log tells what was done", async () => {
      const cost = "7654.32";
      const mine = await create({ quantity: "3", unitCost: cost });
      await change("PRODUCT_MANAGER", mine.recordNo, {
        version: 1,
        unitCost: "7654.31",
        reason: "For the new branch",
      });
      const last = await giveUp("PRODUCT_MANAGER", mine.recordNo, {
        version: 2,
        reason: "Ordered twice",
      });
      const events = (await auditEvents(t)).filter(
        ({ entityId }) => entityId === mine.recordNo,
      );
      expect(
        events.map(({ action, entityType, summary, changes }) => ({
          action,
          entityType,
          summary,
          changes,
        })),
      ).toEqual([
        {
          action: "spr.created",
          entityType: "Spr",
          summary: expect.stringMatching(
            / started draft SPR SPR-\d{8}-\d{4}$/,
          ) as unknown,
          changes: { itemNo: item.no, vendorNo: vendor.no },
        },
        {
          action: "spr.updated",
          entityType: "Spr",
          summary: expect.stringContaining(" changed draft SPR ") as unknown,
          changes: {
            fields: ["unitCost", "reason"],
            version: { from: 1, to: 2 },
          },
        },
        {
          action: "spr.voided",
          entityType: "Spr",
          summary: expect.stringContaining(" voided draft SPR ") as unknown,
          changes: { reason: "Ordered twice", version: { from: 2, to: 3 } },
        },
      ]);
      for (const event of events) {
        expect(event.actor).toMatchObject({ role: "PRODUCT_MANAGER" });
        expect(event.ip).toMatch(/127\.0\.0\.1$|^::1$/);
      }
      // Each leads back to the request that wrote it.
      expect(events.at(-1)?.traceId).toBe(last.headers["x-request-id"]);
      expect(new Set(events.map(({ traceId }) => traceId)).size).toBe(3);
      // The cost itself, and three times it. A part of it is enough to give it away.
      for (const figure of ["7654.3", "22962.9"]) {
        expect(JSON.stringify(events)).not.toContain(figure);
        expect(JSON.stringify(t.logLines())).not.toContain(figure);
      }
      const log = await get(
        "AUDITOR",
        `${API}/operation-log/Spr/${mine.recordNo}`,
      );
      expect(log.status, log.text).toBe(200);
      expect(log.text).toContain("voided draft SPR");
      expect(log.text).not.toContain("7654.3");
    });
  });

  it("follows the matrix: a Product manager who loses the permission still reads, and writes nothing", async () => {
    const permissions = t.app.get(RolePermissionRepository, { strict: false });
    const mine = await create();
    await permissions.revoke("PRODUCT_MANAGER", "spr.raise");
    try {
      expect((await start("PRODUCT_MANAGER")).status).toBe(403);
      expect(await read(mine.recordNo)).toEqual(mine);
    } finally {
      await permissions.grant("PRODUCT_MANAGER", "spr.raise");
    }
    expect((await start("PRODUCT_MANAGER")).status).toBe(201);
  });
});
