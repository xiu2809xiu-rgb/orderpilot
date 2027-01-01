import { syntheticDataset } from "@orderpilot/synthetic-data";
import {
  INBOX_ROLES,
  SPR_DECISION_RECORDED_MESSAGE,
  ROLES,
  errorEnvelopeSchema,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RecordNumberService } from "../../src/modules/workflows/record-number.service.js";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import {
  orderFlowResponseSchema,
  reminderListResponseSchema,
  sprDecisionResponseSchema,
  sprResponseSchema,
  taskListResponseSchema,
  documentConfigResponseSchema,
  paymentResponseSchema,
} from "../../src/modules/workflows/workflows.schemas.js";

const W = `${API}/workflows`;
// The data is relative to today, so the numbers are read from it, not typed.
const data = syntheticDataset();
const waiting = data.orders.find((o) => o.scenario.kind === "awaiting-payment");
const suggested = data.sprs.find((s) => s.status === "suggested");
if (!waiting || !suggested)
  throw new Error("The dataset has no sample to test");
const ORDER = waiting.header.no;
const SPR = suggested.recordNo;
const submitted = data.sprs.find((s) => s.status === "submitted");
if (!submitted) throw new Error("The dataset has no submitted SPR");
/** One the state machine runs, because a decision really moves its order. */
const WAITING_SPR = submitted.recordNo;

describe("the area 2 routes", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  beforeAll(async () => {
    await resetTestData();
    // Area 2 routes SPRs with the approver group (ADR 0056, #251).
    t = await createTestApp({ APPROVER_GROUP: "on" });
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

  describe("task inboxes", () => {
    it("gives each role with an inbox its own tasks, marked as mock", async () => {
      for (const role of INBOX_ROLES) {
        const res = await call(t, as(role), "get", `${W}/tasks`);
        expect(res.status, role).toBe(200);
        const body = taskListResponseSchema.parse(res.body);
        expect(body.meta.mock).toBe(true);
        expect(body.data.length).toBeGreaterThan(0);
        expect(body.data.every((task) => task.assigneeRole === role)).toBe(
          true,
        );
      }
    });

    it("refuses a role with no inbox, and a signed-out caller", async () => {
      const admin = await call(t, as("SYSTEM_ADMIN"), "get", `${W}/tasks`);
      expect(admin.status).toBe(403);
      const noInbox = await call(t, as("MANAGEMENT"), "get", `${W}/tasks`);
      expect(noInbox.status).toBe(403);
      expect((await call(t, null, "get", `${W}/tasks`)).status).toBe(401);
    });

    it("lets only the roles that oversee open another role's inbox", async () => {
      const path = `${W}/inboxes/WAREHOUSE/tasks`;
      const management = await call(t, as("MANAGEMENT"), "get", path);
      expect(management.status).toBe(200);
      expect(
        taskListResponseSchema
          .parse(management.body)
          .data.every((task) => task.assigneeRole === "WAREHOUSE"),
      ).toBe(true);
      expect((await call(t, as("AUDITOR"), "get", path)).status).toBe(200);
      // The warehouse may not read the finance inbox, by the route or the permission.
      expect(
        (await call(t, as("WAREHOUSE"), "get", `${W}/inboxes/FINANCE/tasks`))
          .status,
      ).toBe(403);
    });

    it("rejects a role that has no inbox in the path, and a bad page size", async () => {
      const bad = await call(
        t,
        as("MANAGEMENT"),
        "get",
        `${W}/inboxes/AUDITOR/tasks`,
      );
      expect(bad.status).toBe(400);
      expect(errorEnvelopeSchema.parse(bad.body).error.code).toBe(
        "VALIDATION_FAILED",
      );
      expect(
        (await call(t, as("SUPPORT"), "get", `${W}/tasks?pageSize=0`)).status,
      ).toBe(400);
    });

    it("keeps only overdue tasks when asked", async () => {
      const res = await call(
        t,
        as("LOGISTICS"),
        "get",
        `${W}/tasks?overdue=true`,
      );
      const { data } = taskListResponseSchema.parse(res.body);
      expect(data.length).toBeGreaterThan(0);
      expect(data.every((task) => task.overdue)).toBe(true);
    });

    it("keeps only one order's tasks when asked, however far down the inbox they stand", async () => {
      const tasks = async (query: string) =>
        taskListResponseSchema.parse(
          (await call(t, as("LOGISTICS"), "get", `${W}/tasks?${query}`)).body,
        );
      const { data } = await tasks("pageSize=200");
      const last = data.at(-1)?.orderNo ?? "";
      const own = data.filter((task) => task.orderNo === last);
      const found = await tasks(`orderNo=${last}&pageSize=1`);
      expect(data.length).toBeGreaterThan(own.length);
      expect(found.data[0]?.orderNo).toBe(last);
      expect(found.meta.total).toBe(own.length);
      expect((await tasks("orderNo=SO-9999")).meta.total).toBe(0);
    });
  });

  describe("an order's steps and timeline", () => {
    it("returns the steps, the timeline and the payment, not as mock once the state machine runs the order", async () => {
      const res = await call(
        t,
        as("FINANCE"),
        "get",
        `${W}/orders/${ORDER}/flow`,
      );
      expect(res.status).toBe(200);
      const body = orderFlowResponseSchema.parse(res.body);
      // A prepayment order runs on the machine (#290), so its status is real.
      expect(body.meta.mock).toBe(false);
      expect(body.data.payment.prepaymentPercent).toBe(
        waiting.header.prepaymentPercent,
      );
      expect(body.data.steps.some((step) => step.state === "current")).toBe(
        true,
      );
      // The order page lists these: the customer PO is always there.
      expect(body.data.documents.map((d) => d.type)).toContain("CUSTOMER_PO");
    });

    it("answers 404 for an order that is not in the data", async () => {
      const res = await call(
        t,
        as("FINANCE"),
        "get",
        `${W}/orders/SO-9999/flow`,
      );
      expect(res.status).toBe(404);
    });
  });

  describe("the SPR approval page", () => {
    it("returns the SPR with its suggested fields and the approver's setup", async () => {
      const res = await call(t, as("APPROVER"), "get", `${W}/sprs/${SPR}`);
      expect(res.status).toBe(200);
      const body = sprResponseSchema.parse(res.body);
      expect(body.data.ref).toEqual({ recordNo: SPR, navisionNo: null });
      expect(body.data.fields.some((f) => f.origin === "suggested")).toBe(true);
      expect(body.data.approver.setup.unlimitedPurchaseApproval).toBe(true);
      expect(body.data.basis.runRate3m).toMatch(/^\d+(\.\d+)?$/);
    });

    it("lets the approver approve or reject with a comment, and moves the order", async () => {
      const undo = () =>
        call(t, as("APPROVER"), "post", `${W}/sprs/${WAITING_SPR}/undo`, {
          csrf: true,
        });
      for (const action of ["approve", "reject"] as const) {
        const res = await call(
          t,
          as("APPROVER"),
          "post",
          `${W}/sprs/${WAITING_SPR}/${action}`,
          { csrf: true, body: { comment: "Checked against the quote." } },
        );
        expect(res.status, action).toBe(200);
        const body = sprDecisionResponseSchema.parse(res.body);
        expect(body.data.applied).toBe(true);
        expect(body.data.message).toBe(SPR_DECISION_RECORDED_MESSAGE);
        const after = await call(
          t,
          as("APPROVER"),
          "get",
          `${W}/sprs/${WAITING_SPR}`,
        );
        expect(sprResponseSchema.parse(after.body).data.decision?.outcome).toBe(
          action === "approve" ? "approved" : "rejected",
        );
        await undo();
      }
    });

    it("needs a comment", async () => {
      const res = await call(
        t,
        as("APPROVER"),
        "post",
        `${W}/sprs/${SPR}/approve`,
        { csrf: true, body: { comment: "   " } },
      );
      expect(res.status).toBe(400);
    });

    it("refuses a role that cannot decide, and a request without the CSRF header", async () => {
      const body = { comment: "Looks fine." };
      const pm = await call(
        t,
        as("PRODUCT_MANAGER"),
        "post",
        `${W}/sprs/${SPR}/approve`,
        { csrf: true, body },
      );
      expect(pm.status).toBe(403);
      const noCsrf = await call(
        t,
        as("APPROVER"),
        "post",
        `${W}/sprs/${SPR}/approve`,
        { body },
      );
      expect(noCsrf.status).toBe(403);
    });
  });

  describe("payments", () => {
    const body = {
      paymentType: "prepayment",
      amount: "1000.00",
      currencyCode: "USD",
      reference: "TT-0004",
      paidOn: data.asOf,
    };

    it("takes a payment type and keeps the confirmation on mock data", async () => {
      const res = await call(
        t,
        as("FINANCE"),
        "post",
        `${W}/orders/${ORDER}/payments`,
        { csrf: true, body },
      );
      expect(res.status).toBe(200);
      const answer = paymentResponseSchema.parse(res.body).data;
      expect(answer.applied).toBe(true);
      await call(
        t,
        as("FINANCE"),
        "post",
        `${W}/orders/${ORDER}/payments/${answer.paymentId}/undo`,
        { csrf: true },
      );
    });

    it("refuses an unknown payment type and a role that cannot confirm", async () => {
      const unknown = await call(
        t,
        as("FINANCE"),
        "post",
        `${W}/orders/${ORDER}/payments`,
        { csrf: true, body: { ...body, paymentType: "GIFT" } },
      );
      expect(unknown.status).toBe(400);
      const support = await call(
        t,
        as("SUPPORT"),
        "post",
        `${W}/orders/${ORDER}/payments`,
        { csrf: true, body },
      );
      expect(support.status).toBe(403);
    });
  });

  describe("reminders and configuration", () => {
    it("lists a role's reminders, as mock", async () => {
      const res = await call(t, as("LOGISTICS"), "get", `${W}/reminders`);
      const body = reminderListResponseSchema.parse(res.body);
      expect(body.meta.mock).toBe(true);
      expect(body.data.every((r) => r.toRole === "LOGISTICS")).toBe(true);
    });

    it("reads the document settings from the table, not from code", async () => {
      const res = await call(t, as("SUPPORT"), "get", `${W}/document-config`);
      const { data } = documentConfigResponseSchema.parse(res.body);
      expect(data.map((entry) => entry.documentType)).toContain("SPR");
      const spr = data.find((entry) => entry.documentType === "SPR");
      expect(
        spr?.fields.find((field) => field.key === "deliveryTerms")
          ?.defaultValue,
      ).toBe("FOB");
    });
  });

  describe("record numbers", () => {
    it("hands out distinct numbers to requests that arrive together", async () => {
      const service = t.app.get(RecordNumberService);
      // A day that no sample order can have: the seed puts the counter of a
      // sample's day past its number, and the samples move with today.
      const at = new Date("2099-01-15T02:00:00Z");
      const numbers = await Promise.all(
        Array.from({ length: 12 }, () => service.next("SPR", at)),
      );
      expect(new Set(numbers).size).toBe(12);
      expect(numbers.every((n) => n.startsWith("SPR-20990115-"))).toBe(true);
      expect([...numbers].sort()[0]).toBe("SPR-20990115-0001");
    });
  });
});
