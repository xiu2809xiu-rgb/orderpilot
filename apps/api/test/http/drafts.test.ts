import {
  ROLES,
  draftListResponseSchema,
  draftResponseSchema,
  errorEnvelopeSchema,
  type Draft,
  type Role,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { DraftOrderReader } from "../../src/modules/drafts/draft-order.reader.js";
import { seedRolePermissions } from "../../src/modules/governance/role-permission-seed.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const D = `${API}/drafts`;
const UNKNOWN_ID = "0192f3c4-7b1e-7c3a-9d2f-5a6b7c8d9e0f";
const PLACEHOLDER_DOMAIN = "customers.example.test";

const dataset = syntheticDataset();
const sampleOrders = dataset.orders.map((order) => order.header);
/** One order for each test that counts drafts, so the cap of five never crosses a test. */
let nextOrder = 0;
function freshOrder() {
  const header = sampleOrders[nextOrder++];
  if (!header) throw new Error("the synthetic set ran out of orders");
  return header;
}

let counter = 0;
const nextId = (label: string): string =>
  `drafts-http-${label}-${String(++counter)}`;

const codeOf = (body: unknown): string =>
  errorEnvelopeSchema.parse(body).error.code;

describe("the draft routes over HTTP", () => {
  let t: TestApp;
  const as = new Map<Role, Browser>();
  const browser = (role: Role): Browser => {
    const found = as.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  const db = () => t.app.get(Database).client;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) as.set(role, await demoSignIn(t, role));
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  const post = (role: Role, body: object, requestId = nextId("post")) =>
    call(t, browser(role), "post", D, { csrf: true, body }).set(
      "X-Request-Id",
      requestId,
    );
  const create = async (
    orderNo: string,
    extra: Record<string, unknown> = {},
    role: Role = "SUPPORT",
  ): Promise<Draft> => {
    const res = await post(role, {
      kind: "CUSTOMER_ORDER_UPDATE",
      subjectType: "ORDER",
      subjectNo: orderNo,
      mode: "blank",
      ...extra,
    });
    expect(res.status, res.text).toBe(201);
    return draftResponseSchema.parse(res.body).data;
  };
  const patch = (id: string, body: object, role: Role = "SUPPORT") =>
    call(t, browser(role), "patch", `${D}/${id}`, { csrf: true, body });
  const discard = (id: string, body: object, role: Role = "SUPPORT") =>
    call(t, browser(role), "post", `${D}/${id}/discard`, { csrf: true, body });
  const draftCount = () => db().draft.count();
  const events = async (action: string, traceId?: string) =>
    (await auditEvents(t)).filter(
      (e) =>
        e.action === action && (traceId === undefined || e.traceId === traceId),
    );

  describe("without a session", () => {
    it("is 401 on every route", async () => {
      for (const [method, path] of [
        ["get", D],
        ["get", `${D}/${UNKNOWN_ID}`],
        ["post", D],
        ["patch", `${D}/${UNKNOWN_ID}`],
        ["post", `${D}/${UNKNOWN_ID}/discard`],
      ] as const) {
        const res = await call(t, null, method, path, { body: {} });
        expect(res.status, `${method} ${path}`).toBe(401);
        expect(codeOf(res.body)).toBe("UNAUTHENTICATED");
      }
    });
  });

  describe("the permissions", () => {
    const REFUSED = ROLES.filter((role) => role !== "SUPPORT");

    it("is 403 for every role but Support on every route, audited with the permission, and stores nothing", async () => {
      const sent: { label: string; requestId: string }[] = [];
      for (const role of REFUSED) {
        for (const [method, path] of [
          ["get", D],
          ["get", `${D}/${UNKNOWN_ID}`],
          ["post", D],
          ["patch", `${D}/${UNKNOWN_ID}`],
          ["post", `${D}/${UNKNOWN_ID}/discard`],
        ] as const) {
          const requestId = nextId(role);
          const res = await call(t, browser(role), method, path, {
            csrf: true,
            body: {},
          }).set("X-Request-Id", requestId);
          expect(res.status, `${role} ${method} ${path}`).toBe(403);
          expect(codeOf(res.body)).toBe("FORBIDDEN");
          sent.push({ label: `${role} ${method} ${path}`, requestId });
        }
      }
      // One read of the trail for all of them: the chain is long by now.
      const refusals = (await auditEvents(t)).filter(
        (e) => e.action === "auth.permission.refused",
      );
      for (const { label, requestId } of sent) {
        const found = refusals.filter((e) => e.traceId === requestId);
        expect(found, label).toHaveLength(1);
        expect(found[0]?.changes, label).toMatchObject({
          permission: "drafts.read",
        });
      }
      expect(await draftCount()).toBe(0);
    }, 60_000);

    it("lets a role that holds drafts.read and not drafts.edit read, and refuses it every write", async () => {
      await db().rolePermission.createMany({
        data: [{ role: "APPROVER", permission: "drafts.read" }],
        skipDuplicates: true,
      });
      try {
        const draft = await create(freshOrder().no);
        const approver = await demoSignIn(t, "APPROVER");
        const read = await call(t, approver, "get", `${D}/${draft.id}`);
        expect(read.status, read.text).toBe(200);
        const list = await call(t, approver, "get", D);
        expect(list.status).toBe(200);

        const before = await draftCount();
        for (const [method, path, body] of [
          [
            "post",
            D,
            {
              kind: "CUSTOMER_ORDER_UPDATE",
              subjectType: "ORDER",
              subjectNo: draft.subjectNo,
              mode: "blank",
            },
          ],
          ["patch", `${D}/${draft.id}`, { version: 1, subject: "Changed" }],
          ["post", `${D}/${draft.id}/discard`, { version: 1 }],
        ] as const) {
          const requestId = nextId("approver");
          const res = await call(t, approver, method, path, {
            csrf: true,
            body,
          }).set("X-Request-Id", requestId);
          expect(res.status, `${method} ${path}`).toBe(403);
          const [refusal] = await events("auth.permission.refused", requestId);
          expect(refusal?.changes, `${method} ${path}`).toMatchObject({
            permission: "drafts.edit",
          });
        }
        expect(await draftCount()).toBe(before);
        const unchanged = await db().draft.findUniqueOrThrow({
          where: { id: draft.id },
        });
        expect(unchanged.version).toBe(1);
        expect(unchanged.status).toBe("DRAFT");
      } finally {
        await db().rolePermission.deleteMany({
          where: { role: "APPROVER", permission: "drafts.read" },
        });
      }
    });

    it("refuses a role that may not see prices even when the matrix grants it both permissions, and audits it", async () => {
      await db().rolePermission.createMany({
        data: [
          { role: "WAREHOUSE", permission: "drafts.read" },
          { role: "WAREHOUSE", permission: "drafts.edit" },
        ],
        skipDuplicates: true,
      });
      try {
        const requestId = nextId("warehouse-granted");
        const res = await post(
          "WAREHOUSE",
          {
            kind: "CUSTOMER_ORDER_UPDATE",
            subjectType: "ORDER",
            subjectNo: freshOrder().no,
            mode: "blank",
          },
          requestId,
        );
        expect(res.status, res.text).toBe(403);
        const [refusal] = await events("draft.refused", requestId);
        expect(refusal?.changes).toMatchObject({ rule: "price-masked" });
        expect((await call(t, browser("WAREHOUSE"), "get", D)).status).toBe(
          403,
        );
      } finally {
        await db().rolePermission.deleteMany({
          where: {
            role: "WAREHOUSE",
            permission: { in: ["drafts.read", "drafts.edit"] },
          },
        });
      }
    });

    it("reaches an existing database through the seed, and never gives drafts.edit to the system admin", async () => {
      await db().rolePermission.deleteMany({
        where: { role: "SUPPORT", permission: { startsWith: "drafts." } },
      });
      await db().rolePermission.create({
        data: { role: "SYSTEM_ADMIN", permission: "drafts.edit" },
      });
      await seedRolePermissions(t.app);
      const rows = await db().rolePermission.findMany({
        where: { permission: { startsWith: "drafts." } },
        orderBy: [{ role: "asc" }, { permission: "asc" }],
      });
      expect(rows).toEqual([
        { role: "SUPPORT", permission: "drafts.edit" },
        { role: "SUPPORT", permission: "drafts.read" },
        { role: "SUPPORT", permission: "drafts.send" },
      ]);
    });
  });

  describe("making a draft from a blank", () => {
    it("is 201 with a starter text, a placeholder recipient on a reserved domain, and no AI", async () => {
      const order = freshOrder();
      const draft = await create(order.no);
      expect(draft).toMatchObject({
        kind: "CUSTOMER_ORDER_UPDATE",
        subjectType: "ORDER",
        subjectNo: order.no,
        customerNo: order.sellToCustomerNo,
        origin: "PERSON",
        ai: null,
        status: "DRAFT",
        version: 1,
        editedById: null,
        discardedById: null,
      });
      expect(draft.recipient).toBe(
        `${order.sellToCustomerNo.toLowerCase()}@${PLACEHOLDER_DOMAIN}`,
      );
      expect(draft.subject).toContain(order.externalDocumentNo);
      expect(draft.body.length).toBeGreaterThan(20);
    });

    it("keeps the recipient the person gives, trimmed and lower-cased, when it is on a reserved domain", async () => {
      const draft = await create(freshOrder().no, {
        recipient: "  Buyer@Mail.EXAMPLE.org ",
      });
      expect(draft.recipient).toBe("buyer@mail.example.org");
    });

    it("audits the draft with the signed-in person, the sizes and a digest, and never the text", async () => {
      const requestId = nextId("audited");
      const order = freshOrder();
      const res = await post(
        "SUPPORT",
        {
          kind: "CUSTOMER_REVISE_PO",
          subjectType: "ORDER",
          subjectNo: order.no,
          mode: "blank",
        },
        requestId,
      );
      const draft = draftResponseSchema.parse(res.body).data;
      const [event] = await events("draft.created", requestId);
      expect(event).toMatchObject({
        entityType: "Draft",
        entityId: draft.id,
        actor: { kind: "user", role: "SUPPORT" },
      });
      expect(event?.changes).toMatchObject({
        kind: "CUSTOMER_REVISE_PO",
        subjectNo: order.no,
        origin: "PERSON",
        version: 1,
        recipientDomain: PLACEHOLDER_DOMAIN,
        subjectLength: draft.subject.length,
        bodyLength: draft.body.length,
        mode: "blank",
      });
      expect(String(event?.changes?.digest)).toMatch(/^[0-9a-f]{64}$/);
      const written = JSON.stringify(event);
      expect(written).not.toContain(draft.body.slice(0, 40));
      expect(written).not.toContain(draft.subject);
      expect(written).not.toContain(draft.recipient);
    });

    it("is 404 for an unknown order and stores nothing", async () => {
      const before = await draftCount();
      const res = await post("SUPPORT", {
        kind: "CUSTOMER_ORDER_UPDATE",
        subjectType: "ORDER",
        subjectNo: "SO-20990101-0001",
        mode: "blank",
      });
      expect(res.status).toBe(404);
      expect(codeOf(res.body)).toBe("NOT_FOUND");
      expect(await draftCount()).toBe(before);
    });

    it("is 404 for an unknown order with a bad recipient, and writes no refusal row naming the order", async () => {
      const requestId = nextId("unknown-recipient");
      const res = await post(
        "SUPPORT",
        {
          kind: "CUSTOMER_ORDER_UPDATE",
          subjectType: "ORDER",
          subjectNo: "SO-20990101-0002",
          mode: "blank",
          recipient: "someone@gmail.com",
        },
        requestId,
      );
      expect(res.status).toBe(404);
      expect(await events("draft.refused", requestId)).toHaveLength(0);
    });

    it("is 422 for an SPR subject until an SPR kind exists, audited, and stores nothing", async () => {
      const before = await draftCount();
      const requestId = nextId("spr");
      const res = await post(
        "SUPPORT",
        {
          kind: "CUSTOMER_ORDER_UPDATE",
          subjectType: "SPR",
          subjectNo: "SPR-20261101-0001",
          mode: "blank",
        },
        requestId,
      );
      expect(res.status).toBe(422);
      expect(codeOf(res.body)).toBe("DRAFT_NOT_AVAILABLE");
      expect(await draftCount()).toBe(before);
      const [refusal] = await events("draft.refused", requestId);
      expect(refusal?.changes).toMatchObject({
        rule: "kind-or-subject",
        subjectType: "SPR",
      });
    });
  });

  describe("validation", () => {
    const valid = (): Record<string, unknown> => ({
      kind: "CUSTOMER_ORDER_UPDATE",
      subjectType: "ORDER",
      subjectNo: sampleOrders[0]?.no,
      mode: "blank",
    });

    it("is 400 for a body that is empty, has an unknown kind or mode, or carries a field the server decides", async () => {
      const before = await draftCount();
      for (const body of [
        {},
        { ...valid(), kind: "SPR_NOTE" },
        { ...valid(), mode: "auto" },
        { ...valid(), subjectNo: "" },
        { ...valid(), origin: "PERSON" },
        { ...valid(), status: "SENT" },
        { ...valid(), recipient: "" },
      ]) {
        const res = await post("SUPPORT", body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(codeOf(res.body)).toBe("VALIDATION_FAILED");
      }
      expect(await draftCount()).toBe(before);
    });

    it("is 400 with a recipient detail for an address on a real domain, two addresses, a display name and a line break, and audits each without the address", async () => {
      const before = await draftCount();
      for (const recipient of [
        "someone@gmail.com",
        "a@example.com, b@example.com",
        "Buyer <buyer@example.com>",
        "a@example.com\r\nBcc: x@example.com",
        "a%b@example.com",
      ]) {
        const requestId = nextId("recipient");
        const res = await post("SUPPORT", { ...valid(), recipient }, requestId);
        expect(res.status, recipient).toBe(400);
        const { error } = errorEnvelopeSchema.parse(res.body);
        expect(error.code).toBe("VALIDATION_FAILED");
        expect(error.details?.[0]?.path).toBe("recipient");
        const [refusal] = await events("draft.refused", requestId);
        expect(refusal?.changes).toMatchObject({ rule: "recipient" });
        expect(JSON.stringify(refusal)).not.toContain("gmail");
        expect(JSON.stringify(refusal)).not.toContain("Bcc");
      }
      expect(await draftCount()).toBe(before);
    });
  });

  describe("reading", () => {
    it("lists an order's drafts newest first, filters by status, and reads one by id", async () => {
      const order = freshOrder();
      const first = await create(order.no);
      const second = await create(order.no);
      const third = await create(order.no);
      await discard(first.id, { version: 1 });

      const list = await call(
        t,
        browser("SUPPORT"),
        "get",
        `${D}?subjectType=ORDER&subjectNo=${order.no}&pageSize=2`,
      );
      expect(list.status, list.text).toBe(200);
      const page = draftListResponseSchema.parse(list.body);
      expect(page.meta).toMatchObject({ page: 1, pageSize: 2, total: 3 });
      expect(page.data.map((d) => d.id)).toEqual([third.id, second.id]);

      const open = draftListResponseSchema.parse(
        (
          await call(
            t,
            browser("SUPPORT"),
            "get",
            `${D}?subjectNo=${order.no}&status=DRAFT`,
          )
        ).body,
      );
      expect(open.meta.total).toBe(2);
      expect(open.data.every((d) => d.status === "DRAFT")).toBe(true);

      const one = await call(t, browser("SUPPORT"), "get", `${D}/${second.id}`);
      expect(draftResponseSchema.parse(one.body).data).toEqual(second);
    });

    it("lists nothing for an SPR, and takes its number for no order's", async () => {
      const list = await call(
        t,
        browser("SUPPORT"),
        "get",
        `${D}?subjectType=SPR&subjectNo=SPR-20261101-0001`,
      );
      expect(list.status, list.text).toBe(200);
      const page = draftListResponseSchema.parse(list.body);
      expect(page.data).toEqual([]);
      expect(page.meta.total).toBe(0);
    });

    it("is 404 for an unknown id and for the drafts of an unknown order", async () => {
      expect(
        (await call(t, browser("SUPPORT"), "get", `${D}/${UNKNOWN_ID}`)).status,
      ).toBe(404);
      expect(
        (await call(t, browser("SUPPORT"), "get", `${D}?subjectNo=SO-NOPE-1`))
          .status,
      ).toBe(404);
    });

    it("is 400 for a page or a status that is not one", async () => {
      for (const query of ["page=0", "pageSize=1000", "status=SENDING"]) {
        const res = await call(t, browser("SUPPORT"), "get", `${D}?${query}`);
        expect(res.status, query).toBe(400);
      }
    });
  });

  describe("editing", () => {
    it("changes the subject and the text, counts the version, and audits the fields and never the text", async () => {
      const draft = await create(freshOrder().no);
      const requestId = nextId("edit");
      const res = await patch(draft.id, {
        version: 1,
        subject: "Your order is on its way",
        body: "Hello,\n\nYour order ships on 2026-12-30.\n",
      }).set("X-Request-Id", requestId);
      expect(res.status, res.text).toBe(200);
      const edited = draftResponseSchema.parse(res.body).data;
      expect(edited).toMatchObject({
        subject: "Your order is on its way",
        version: 2,
        origin: "PERSON",
        status: "DRAFT",
      });
      expect(edited.editedById).not.toBeNull();
      expect(edited.editedAt).not.toBeNull();
      const [event] = await events("draft.edited", requestId);
      expect(event?.changes).toMatchObject({
        fields: ["subject", "body"],
        version: 2,
      });
      expect(JSON.stringify(event)).not.toContain("ships on");
      expect(event?.actor).toMatchObject({ kind: "user", role: "SUPPORT" });
    });

    it("is 409 for a stale version and changes nothing", async () => {
      const draft = await create(freshOrder().no);
      expect((await patch(draft.id, { version: 1, subject: "A" })).status).toBe(
        200,
      );
      const stale = await patch(draft.id, { version: 1, subject: "B" });
      expect(stale.status).toBe(409);
      expect(codeOf(stale.body)).toBe("CONFLICT");
      const row = await db().draft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(row.subject).toBe("A");
      expect(row.version).toBe(2);
    });

    it("lets only one of two edits at the same version win", async () => {
      const draft = await create(freshOrder().no);
      const [a, b] = await Promise.all([
        patch(draft.id, { version: 1, subject: "First" }),
        patch(draft.id, { version: 1, subject: "Second" }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const row = await db().draft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(row.version).toBe(2);
    });

    it("is 400 for no change, a line break in the subject, an empty or over-long text, and a field it may not set", async () => {
      const draft = await create(freshOrder().no);
      for (const body of [
        { version: 1 },
        { version: 1, subject: "a\r\nBcc: x@example.com" },
        { version: 1, subject: "" },
        { version: 1, subject: "x".repeat(151) },
        { version: 1, body: "" },
        { version: 1, body: "x".repeat(4001) },
        { version: 1, status: "SENT" },
        { subject: "No version" },
      ]) {
        const res = await patch(draft.id, body);
        expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
      }
      const row = await db().draft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(row.version).toBe(1);
    });

    it("is 400 for a real recipient, keeps the draft, and is 404 for an unknown id", async () => {
      const draft = await create(freshOrder().no);
      const res = await patch(draft.id, {
        version: 1,
        recipient: "buyer@gmail.com",
      });
      expect(res.status).toBe(400);
      const row = await db().draft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(row.recipient).toBe(draft.recipient);
      expect(
        (await patch(UNKNOWN_ID, { version: 1, subject: "A" })).status,
      ).toBe(404);
    });

    it("is 422 for a text that holds bank details, audited without the text, and changes nothing", async () => {
      const draft = await create(freshOrder().no);
      const requestId = nextId("bank");
      const res = await patch(draft.id, {
        version: 1,
        body: "Please pay to GB82 WEST 1234 5698 7654 32 this week.",
      }).set("X-Request-Id", requestId);
      expect(res.status, res.text).toBe(422);
      expect(codeOf(res.body)).toBe("DRAFT_CONTENT_REFUSED");
      expect(res.text).not.toContain("GB82");
      const [refusal] = await events("draft.refused", requestId);
      expect(refusal?.changes).toMatchObject({
        rule: "content",
        reason: "bank-detail",
      });
      expect(JSON.stringify(refusal)).not.toContain("GB82");
      const row = await db().draft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(row.version).toBe(1);
    });
  });

  describe("discarding", () => {
    it("ends the draft, keeps the row, audits the reason, and refuses every later move", async () => {
      const draft = await create(freshOrder().no);
      const requestId = nextId("discard");
      const res = await discard(draft.id, {
        version: 1,
        reason: "The customer already rang",
      }).set("X-Request-Id", requestId);
      expect(res.status, res.text).toBe(200);
      const done = draftResponseSchema.parse(res.body).data;
      expect(done).toMatchObject({
        status: "DISCARDED",
        version: 2,
        discardReason: "The customer already rang",
      });
      expect(done.discardedById).not.toBeNull();
      const [event] = await events("draft.discarded", requestId);
      expect(event?.changes).toMatchObject({
        reason: "The customer already rang",
      });

      const again = await discard(draft.id, { version: 2 });
      expect(again.status).toBe(409);
      expect(codeOf(again.body)).toBe("CONFLICT");
      expect((await discard(draft.id, { version: 1 })).status).toBe(409);
      expect(
        (await patch(draft.id, { version: 2, subject: "Back again" })).status,
      ).toBe(409);
      expect(
        await db().draft.count({
          where: { id: draft.id, status: "DISCARDED" },
        }),
      ).toBe(1);
    });

    it("is 409 for a stale version, 400 for a reason that is too long, and 404 for an unknown id", async () => {
      const draft = await create(freshOrder().no);
      await patch(draft.id, { version: 1, subject: "A" });
      expect((await discard(draft.id, { version: 1 })).status).toBe(409);
      expect(
        (await discard(draft.id, { version: 2, reason: "x".repeat(201) }))
          .status,
      ).toBe(400);
      expect((await discard(UNKNOWN_ID, { version: 1 })).status).toBe(404);
      expect(
        (await db().draft.findUniqueOrThrow({ where: { id: draft.id } }))
          .status,
      ).toBe("DRAFT");
    });
  });

  describe("the cap of five open drafts for an order", () => {
    it("refuses the sixth with 409, audits it, and frees a place when one is discarded", async () => {
      const order = freshOrder();
      const made: Draft[] = [];
      for (let n = 0; n < 5; n += 1) made.push(await create(order.no));
      const requestId = nextId("cap");
      const sixth = await post(
        "SUPPORT",
        {
          kind: "CUSTOMER_ORDER_UPDATE",
          subjectType: "ORDER",
          subjectNo: order.no,
          mode: "blank",
        },
        requestId,
      );
      expect(sixth.status).toBe(409);
      const [refusal] = await events("draft.refused", requestId);
      expect(refusal?.changes).toMatchObject({ rule: "cap" });
      const first = made[0];
      if (!first) throw new Error("no draft made");
      await discard(first.id, { version: 1 });
      await create(order.no);
    });
  });

  describe("no delete route, and a send only for a role that may", () => {
    it("has no delete and no put, and refuses a send to a role without drafts.send, leaving the draft as it was", async () => {
      const draft = await create(freshOrder().no);
      for (const [method, path] of [
        ["delete", `${D}/${draft.id}`],
        ["put", `${D}/${draft.id}`],
      ] as const) {
        const res = await call(t, browser("SUPPORT"), method, path, {
          csrf: true,
          body: { version: 1 },
        });
        expect(res.status, `${method} ${path}`).toBe(404);
      }
      // The route exists: a role that lacks the permission is refused by it,
      // not by a missing route. The send itself is tested in drafts-send.test.ts.
      const refused = await call(
        t,
        browser("WAREHOUSE"),
        "post",
        `${D}/${draft.id}/send`,
        { csrf: true, body: { version: 1 } },
      );
      expect(refused.status).toBe(403);
      const row = await db().draft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(row.status).toBe("DRAFT");
      expect(row.sentById).toBeNull();
    });
  });
});

describe("a blank draft whose PO reference is not a clean line", () => {
  let t: TestApp;
  let reference = "";

  /** An order as the reader hands it on, with the PO reference the test sets. */
  const stubReader: Pick<DraftOrderReader, "read"> = {
    read: () =>
      Promise.resolve({
        orderNo: "SO-20261225-0001",
        customerNo: "C-0001",
        customerName: "Synthetic Trading Pte Ltd",
        customerPoReference: reference,
        orderDate: "2026-12-20",
        told: { status: null, shipping: null },
        lines: [],
        short: [],
      }),
  };

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({}, [], (builder) =>
      builder.overrideProvider(DraftOrderReader).useValue(stubReader),
    );
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it.each([
    ["a line break", "PO-4100\r\nBcc: someone@example.com"],
    ["300 characters", "P".repeat(300)],
  ])(
    "is 201 with a one-line subject of 150 or fewer characters for a reference of %s",
    async (_label, value) => {
      reference = value;
      const support = await demoSignIn(t, "SUPPORT");
      const res = await call(t, support, "post", D, {
        csrf: true,
        body: {
          kind: "CUSTOMER_ORDER_UPDATE",
          subjectType: "ORDER",
          subjectNo: "SO-20261225-0001",
          mode: "blank",
        },
      });
      expect(res.status, res.text).toBe(201);
      const draft = draftResponseSchema.parse(res.body).data;
      expect(draft.subject).not.toMatch(/[\r\n]/);
      expect(draft.subject.length).toBeGreaterThan(0);
      expect(draft.subject.length).toBeLessThanOrEqual(150);
    },
  );
});
