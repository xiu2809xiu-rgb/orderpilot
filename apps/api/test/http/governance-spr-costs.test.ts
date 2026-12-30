import { maskedFieldSchema, type Role } from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { demoEmail } from "../../src/auth/demo-accounts.js";
import { ApprovalSetupRepository } from "../../src/modules/governance/approval-setup.repository.js";
import { SprRecordRepository } from "../../src/modules/workflows/spr-record.repository.js";
import { UserRepository } from "../../src/users/user.repository.js";
import {
  API,
  adminByPassword,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const W = `${API}/workflows`;
const SPRS = syntheticDataset().sprs;
const SPR_KINDS = ["RAISE_SPR", "APPROVE_SPR", "PLACE_VENDOR_PO"];
const HIDDEN = {
  field: "item.unitCost",
  masked: true,
  value: null,
  reason: "price",
};

const sprSchema = z.object({
  data: z.object({
    ref: z.object({ recordNo: z.string() }),
    requestedBy: z.object({ role: z.string() }),
    unitCost: maskedFieldSchema,
    amount: maskedFieldSchema,
  }),
});
const tasksSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      amount: maskedFieldSchema.optional(),
    }),
  ),
  meta: z.object({ total: z.int() }),
});

/** "4899.58" as the screens write it too, "4,899.58". */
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

/**
 * #382: an SPR's unit cost and amount follow the item cost's rule, the one
 * the Items page uses, masked with the role of the person asking, on the
 * SPR's page and on the SPR tasks. The answers are read as the contract is
 * once masked, so a plain figure fails to parse: that failure is the leak.
 */
describe("an SPR's cost and amount, masked by the caller's role (#382)", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const as = (role: Role): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  // The roles that read SPRs by default, split by whether they see a cost.
  const SEES_COST = ["PRODUCT_MANAGER", "APPROVER", "MANAGEMENT"] as const;
  const NO_COST = ["SUPPORT", "AUDITOR"] as const;

  async function sprAs(role: Role, recordNo: string) {
    const res = await call(t, as(role), "get", `${W}/sprs/${recordNo}`);
    expect(res.status, `${role} ${recordNo}`).toBe(200);
    return { res, spr: sprSchema.parse(res.body).data };
  }

  async function tasksAs(role: Role, inbox: Role) {
    const res = await call(
      t,
      as(role),
      "get",
      `${W}/inboxes/${inbox}/tasks?pageSize=200`,
    );
    expect(res.status, `${role} reads ${inbox}`).toBe(200);
    const page = tasksSchema.parse(res.body);
    expect(page.data, `${role} gets the whole ${inbox} inbox`).toHaveLength(
      page.meta.total,
    );
    return { res, tasks: page.data };
  }

  const grant = (role: Role, granted: boolean) =>
    call(
      t,
      as("SYSTEM_ADMIN"),
      "put",
      `${API}/governance/matrix/${role}/permissions/spr.read`,
      { csrf: true, body: { granted } },
    );

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of [
      ...SEES_COST,
      ...NO_COST,
      "FINANCE",
      "WAREHOUSE",
      "LOGISTICS",
    ] as const) {
      sessions.set(role, await demoSignIn(t, role));
    }
    sessions.set("SYSTEM_ADMIN", await adminByPassword(t));
  });
  afterAll(async () => {
    await t.close();
  });

  it("shows both figures to the roles that read SPRs and see the item cost", async () => {
    expect(SPRS.length).toBeGreaterThan(40);
    for (const role of SEES_COST) {
      for (const { recordNo, unitCost, amount } of SPRS) {
        const { res, spr } = await sprAs(role, recordNo);
        expect(spr.unitCost, `${role} ${recordNo}`).toMatchObject({
          masked: false,
          value: unitCost,
        });
        expect(spr.amount, `${role} ${recordNo}`).toMatchObject({
          masked: false,
          value: amount,
        });
        // The scan finds both where they are sent, so its empty answer for a
        // masked role below means they are not there.
        expect(figuresIn(res.text, [unitCost, amount])).toEqual([
          unitCost,
          amount,
        ]);
      }
    }
  });

  for (const role of NO_COST) {
    it(`gives ${role} every SPR's cost and amount masked with the reason, and neither figure anywhere in the answer`, async () => {
      for (const { recordNo, unitCost, amount } of SPRS) {
        const { res, spr } = await sprAs(role, recordNo);
        expect(spr.unitCost, recordNo).toMatchObject(HIDDEN);
        expect(spr.amount, recordNo).toMatchObject(HIDDEN);
        expect(figuresIn(res.text, [unitCost, amount]), recordNo).toEqual([]);
        // Masked with the role asking: the product manager who raised it
        // sees costs, and that changes nothing for this reader.
        expect(spr.requestedBy.role, recordNo).toBe("PRODUCT_MANAGER");
      }
    });
  }

  it("masks with the role of the person asking, and keeps nothing from one answer for the next", async () => {
    const { recordNo, amount } = SPRS[0] ?? { recordNo: "", amount: "" };
    const first = await sprAs("SUPPORT", recordNo);
    const between = await sprAs("PRODUCT_MANAGER", recordNo);
    const again = await sprAs("SUPPORT", recordNo);
    expect(first.spr.amount).toMatchObject(HIDDEN);
    expect(between.spr.amount).toMatchObject({ masked: false, value: amount });
    expect(again.spr.amount).toMatchObject(HIDDEN);
    // A copy kept for one person must never be shown to another.
    for (const { res } of [first, between, again]) {
      expect(res.headers["cache-control"]).toBe("no-store");
    }
  });

  it("shows the figures to Finance, and masks them for Warehouse, Logistics and the System admin, once the matrix lets each read SPRs", async () => {
    const { recordNo, unitCost, amount } = SPRS[0] ?? {
      recordNo: "",
      unitCost: "",
      amount: "",
    };
    for (const role of [
      "FINANCE",
      "WAREHOUSE",
      "LOGISTICS",
      "SYSTEM_ADMIN",
    ] as const) {
      // None reads SPRs by default, and none is locked out either.
      const before = await call(t, as(role), "get", `${W}/sprs/${recordNo}`);
      expect(before.status, role).toBe(403);
      expect((await grant(role, true)).status, role).toBe(200);
      try {
        const { res, spr } = await sprAs(role, recordNo);
        if (role === "FINANCE") {
          expect(spr.unitCost).toMatchObject({
            masked: false,
            value: unitCost,
          });
          expect(spr.amount).toMatchObject({ masked: false, value: amount });
        } else {
          expect(spr.unitCost, role).toMatchObject(HIDDEN);
          expect(spr.amount, role).toMatchObject(HIDDEN);
          expect(figuresIn(res.text, [unitCost, amount]), role).toEqual([]);
        }
      } finally {
        expect((await grant(role, false)).status, role).toBe(200);
      }
    }
  });

  it("masks an SPR task's amount for the Auditor, who reads every inbox, and shows it to Management", async () => {
    let checked = 0;
    for (const inbox of ["APPROVER", "PRODUCT_MANAGER"] as const) {
      const shown = (await tasksAs("MANAGEMENT", inbox)).tasks.filter(
        (task) => SPR_KINDS.includes(task.kind) && task.amount,
      );
      const audited = await tasksAs("AUDITOR", inbox);
      const hidden = audited.tasks.filter(
        (task) => SPR_KINDS.includes(task.kind) && task.amount,
      );
      expect(hidden.map((task) => task.id)).toEqual(
        shown.map((task) => task.id),
      );
      const figures = shown.map((task) => task.amount?.value ?? "");
      for (const task of shown) {
        expect(task.amount, task.id).toMatchObject({ masked: false });
        expect(task.amount?.value, task.id).toMatch(/^\d+\.\d{2}$/);
      }
      for (const task of hidden) {
        expect(task.amount, task.id).toMatchObject(HIDDEN);
      }
      expect(figuresIn(audited.res.text, figures), inbox).toEqual([]);
      checked += hidden.length;
    }
    expect(checked).toBeGreaterThan(15);
  });

  it("keeps every other task's amount on the selling price's rule, which the Auditor sees", async () => {
    const { tasks } = await tasksAs("AUDITOR", "FINANCE");
    const priced = tasks.filter((task) => task.amount);
    expect(priced.length).toBeGreaterThan(0);
    for (const task of priced) {
      expect(task.amount, task.id).toMatchObject({
        field: "item.unitPrice",
        masked: false,
      });
    }
  });
});

/**
 * Masking what leaves the server must not change what a decision is judged
 * on: the stored amount, in plain form. With approval limits on, the
 * approver's limit is set just below and then at a pending SPR's stored
 * amount, so only the plain figure can give both answers.
 */
describe("an SPR decision, still judged on the stored amount (#382)", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const as = (role: Role): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  const pending = SPRS.find((spr) => spr.status === "submitted");

  /** The approver's purchase limit, set to `limit`. */
  async function limitApprover(limit: string): Promise<void> {
    const user = await t.app
      .get(UserRepository)
      .findByEmail(demoEmail("APPROVER"));
    if (!user) throw new Error("No demo approver");
    const setups = t.app.get(ApprovalSetupRepository);
    const setup = await setups.find(user.id);
    if (!setup) throw new Error("The approver has no setup");
    await setups.save({
      ...setup,
      purchaseAmountApprovalLimit: limit,
      unlimitedPurchaseApproval: false,
      substituteUserId: null,
      awayFrom: null,
      awayUntil: null,
    });
  }
  const decide = (recordNo: string) =>
    call(t, as("APPROVER"), "post", `${W}/sprs/${recordNo}/approve`, {
      csrf: true,
      body: { comment: "Within the limit." },
    });

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({ APPROVER_GROUP: "on", APPROVAL_LIMITS: "on" });
    for (const role of ["APPROVER", "SUPPORT"] as const) {
      sessions.set(role, await demoSignIn(t, role));
    }
  });
  afterAll(async () => {
    await t.close();
  });

  it("refuses an approver just below the stored amount and lets them decide at it, while Support sees no figure", async () => {
    if (!pending) throw new Error("The dataset has no pending SPR");
    const stored = await t.app
      .get(SprRecordRepository)
      .findByOrder(pending.orderNo);
    if (!stored) throw new Error(`No stored record for ${pending.recordNo}`);
    const cents = Math.round(Number(stored.amount) * 100);
    expect(cents).toBeGreaterThan(1);

    const page = await call(
      t,
      as("SUPPORT"),
      "get",
      `${W}/sprs/${pending.recordNo}`,
    );
    expect(sprSchema.parse(page.body).data.amount).toMatchObject(HIDDEN);

    await limitApprover(((cents - 1) / 100).toFixed(2));
    expect((await decide(pending.recordNo)).status).toBe(403);
    await limitApprover(stored.amount);
    expect((await decide(pending.recordNo)).status).toBe(200);
  });
});
