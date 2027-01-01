import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call } from "../support/auth.js";
import {
  SYNTHETIC_SOURCE,
  type DatasetSource,
} from "../../src/common/synthetic-source.js";
import { DraftOrderReader } from "../../src/modules/drafts/draft-order.reader.js";
import { OrdersService } from "../../src/modules/orders/orders.service.js";
import { WorkflowOrderStatusReader } from "../../src/modules/workflows/workflow-order-status-reader.js";
import {
  DRAFTS,
  UNKNOWN_ID,
  codeOf,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// Who may send, and who may not. Nine sends in all, under the route's ten a
// minute. The stub must see no connection in any of them.

describe("who may send a draft", () => {
  let h: SendHarness;

  beforeAll(async () => {
    h = await startSendHarness();
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("is 401 without a session, and sends nothing", async () => {
    const res = await call(h.t, null, "post", `${DRAFTS}/${UNKNOWN_ID}/send`, {
      body: { version: 1 },
    });
    expect(res.status).toBe(401);
    expect(codeOf(res.body)).toBe("UNAUTHENTICATED");
    expect(h.stub.connections).toBe(0);
  });

  it("is 403 for the warehouse, the product manager, finance and the system admin, each audited with a draft permission, and the draft stays", async () => {
    const draft = await h.createDraft();
    for (const role of [
      "WAREHOUSE",
      "PRODUCT_MANAGER",
      "FINANCE",
      "SYSTEM_ADMIN",
    ] as const) {
      const requestId = `refused-${role}`;
      const res = await h.send(draft.id, { version: 1 }, role, requestId);
      expect(res.status, role).toBe(403);
      expect(codeOf(res.body)).toBe("FORBIDDEN");
      const [refusal] = await h.events("auth.permission.refused", requestId);
      expect(refusal?.changes, role).toMatchObject({
        permission: expect.stringMatching(/^drafts\./) as unknown,
      });
    }
    expect(h.stub.connections).toBe(0);
    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row).toMatchObject({ status: "DRAFT", version: 1, sentById: null });
  });

  it("is 403 for a role that holds drafts.read and drafts.edit but not drafts.send, and the refusal names drafts.send", async () => {
    const draft = await h.createDraft();
    await h.db().rolePermission.createMany({
      data: [
        { role: "APPROVER", permission: "drafts.read" },
        { role: "APPROVER", permission: "drafts.edit" },
      ],
      skipDuplicates: true,
    });
    try {
      const requestId = "refused-approver-send";
      await h.signInAgain("APPROVER");
      const res = await h.send(draft.id, { version: 1 }, "APPROVER", requestId);
      expect(res.status, res.text).toBe(403);
      const [refusal] = await h.events("auth.permission.refused", requestId);
      expect(refusal?.changes).toMatchObject({ permission: "drafts.send" });
      expect(h.stub.connections).toBe(0);
    } finally {
      await h.db().rolePermission.deleteMany({
        where: {
          role: "APPROVER",
          permission: { in: ["drafts.read", "drafts.edit"] },
        },
      });
    }
  });

  it("refuses a role that may not see prices even when it was granted all three permissions, and audits the rule", async () => {
    const draft = await h.createDraft();
    await h.db().rolePermission.createMany({
      data: [
        { role: "WAREHOUSE", permission: "drafts.read" },
        { role: "WAREHOUSE", permission: "drafts.edit" },
        { role: "WAREHOUSE", permission: "drafts.send" },
      ],
      skipDuplicates: true,
    });
    try {
      await h.signInAgain("WAREHOUSE");
      const requestId = "refused-warehouse-granted";
      const res = await h.send(
        draft.id,
        { version: 1 },
        "WAREHOUSE",
        requestId,
      );
      expect(res.status, res.text).toBe(403);
      const [refusal] = await h.events("draft.refused", requestId);
      expect(refusal?.changes).toMatchObject({ rule: "price-masked" });
      expect(h.stub.connections).toBe(0);
      expect((await h.read(draft.id)).status).toBe("DRAFT");
    } finally {
      await h.db().rolePermission.deleteMany({
        where: {
          role: "WAREHOUSE",
          permission: { in: ["drafts.read", "drafts.edit", "drafts.send"] },
        },
      });
    }
  });

  it("is 404 for an unknown id, with no audit row naming it", async () => {
    const requestId = "unknown-id";
    const res = await h.send(UNKNOWN_ID, { version: 1 }, "SUPPORT", requestId);
    expect(res.status).toBe(404);
    expect(codeOf(res.body)).toBe("NOT_FOUND");
    expect(await h.events("draft.refused", requestId)).toHaveLength(0);
    expect(await h.events("draft.send_failed", requestId)).toHaveLength(0);
    expect(h.stub.connections).toBe(0);
  });
});

describe("the draft of an order the person cannot open", () => {
  let h: SendHarness;
  let hidden = false;

  beforeAll(async () => {
    h = await startSendHarness({
      // The real reader makes the draft; one flag then hides every order.
      override: (builder) =>
        builder.overrideProvider(DraftOrderReader).useFactory({
          factory: (
            orders: OrdersService,
            workflow: WorkflowOrderStatusReader,
            samples: DatasetSource,
          ) => {
            const real = new DraftOrderReader(orders, workflow, samples);
            const open = real.open.bind(real);
            real.open = (orderNo, role) =>
              hidden ? Promise.resolve(null) : open(orderNo, role);
            return real;
          },
          inject: [OrdersService, WorkflowOrderStatusReader, SYNTHETIC_SOURCE],
        }),
    });
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("answers 404, as an unknown id does, and sends nothing", async () => {
    const draft = await h.createDraft();
    hidden = true;
    const res = await h.send(draft.id, { version: 1 });
    expect(res.status).toBe(404);
    expect(codeOf(res.body)).toBe("NOT_FOUND");
    expect(h.stub.connections).toBe(0);
    hidden = false;
    expect((await h.read(draft.id)).status).toBe("DRAFT");
  });
});
