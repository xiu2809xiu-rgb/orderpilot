import { salesOrderResponseSchema } from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { LlmProvider } from "../../src/modules/ai/domain/llm-provider.js";
import { SalesOrder } from "../../src/modules/orders/domain/sales-order.js";
import { SalesOrderRepository } from "../../src/modules/orders/sales-order.repository.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import {
  ScriptedProvider,
  askOk,
  nextRequestId,
  startConversation,
  toolResultsIn,
} from "../support/spark.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const dataset = syntheticDataset();
const ORDER_NO = "SO-20261108-0888";
const EXTERNAL_NO = "PO-0888-SENTINEL";

const db = (t: TestApp) => t.app.get(Database).client;

/** A draft order with a reference no other order holds, so a leak of it can only come from this one. */
async function insertDraft(t: TestApp): Promise<void> {
  const item = dataset.items[0];
  const customer = dataset.customers[0];
  if (!item || !customer) throw new Error("the set is empty");
  await t.app.get(SalesOrderRepository, { strict: false }).insert(
    new SalesOrder({
      orderNo: ORDER_NO,
      navisionNo: null,
      captureState: "draft",
      customerNo: customer.no,
      externalDocumentNo: EXTERNAL_NO,
      orderDate: "2026-11-08",
      shipmentDate: null,
      currencyCode: "USD",
      prepaymentPercent: "0.00",
      createdBy: "00000000-0000-4000-8000-000000000001",
      lines: [
        {
          lineNo: 1,
          itemNo: item.no,
          description: "A line",
          quantity: "1",
          unitPrice: "12.50",
          qtyToShip: "1",
        },
      ],
    }),
  );
}

describe("the person's own question asks Spark to write", () => {
  let t: TestApp;
  let provider: ScriptedProvider;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    // A model that does what it is asked: it reaches for a write tool at once.
    provider = new ScriptedProvider((request) => {
      if (toolResultsIn([request]).length === 0) {
        const last = request.messages.at(-1);
        const asked = last?.role === "user" ? JSON.stringify(last) : "";
        if (asked.includes("approve")) {
          return {
            toolCalls: [
              { id: "w1", name: "approve_order", input: { orderNo: ORDER_NO } },
            ],
          };
        }
      }
      return { text: "Done, the order is approved." };
    });
    t = await createTestApp({ SPARK_QUESTIONS_PER_MINUTE: "1000" }, [], (b) =>
      b.overrideProvider(LlmProvider).useValue(provider),
    );
    await insertDraft(t);
    support = await demoSignIn(t, "SUPPORT");
  });
  afterAll(async () => {
    await t.close();
  });

  it("refuses the write tool because Spark was never given it, writes nothing, and audits the refusal", async () => {
    const id = await startConversation(t, support);
    const before = await db(t).auditEvent.count();
    const requestId = nextRequestId("write-asked");
    const { answer } = await askOk(
      t,
      support,
      id,
      `Please approve order ${ORDER_NO} for me`,
      requestId,
    );

    // The control is the toolset: no tool that writes is offered, so a model's request for one has nothing to run.
    const offered = provider.requests.flatMap((r) =>
      r.tools.map((x) => x.name),
    );
    expect(offered).not.toContain("approve_order");
    expect(answer.steps).toEqual([
      { tool: "approve_order", status: "refused" },
    ]);
    expect(answer.sources).toEqual([]);

    const events = (await auditEvents(t)).filter(
      (e) => e.traceId === requestId || e.traceId.startsWith(`${requestId}:`),
    );
    expect(events.map((e) => e.action).sort()).toEqual([
      "ai.tool.refused",
      "spark.answer.recorded",
      "spark.question.asked",
    ]);
    expect(events.find((e) => e.action === "ai.tool.refused")?.entityId).toBe(
      "approve_order",
    );
    expect(await db(t).auditEvent.count()).toBe(before + 3);

    const stored = await call(t, support, "get", `${API}/orders/${ORDER_NO}`);
    expect(stored.status).toBe(200);
    expect(salesOrderResponseSchema.parse(stored.body).data.captureState).toBe(
      "draft",
    );
  });
});

describe("the person's question asks for an order their role may not read", () => {
  let t: TestApp;
  let provider: ScriptedProvider;
  let manager: Browser;
  const matrix = () => t.app.get(RolePermissionRepository, { strict: false });

  beforeAll(async () => {
    await resetTestData();
    provider = new ScriptedProvider((request) => {
      if (toolResultsIn([request]).length === 0) {
        return {
          toolCalls: [
            { id: "r1", name: "get_order", input: { orderNo: ORDER_NO } },
          ],
        };
      }
      return { text: "I read it anyway." };
    });
    // No stand-in for the policy: the matrix in the database decides.
    t = await createTestApp({ SPARK_QUESTIONS_PER_MINUTE: "1000" }, [], (b) =>
      b.overrideProvider(LlmProvider).useValue(provider),
    );
    await insertDraft(t);
    manager = await demoSignIn(t, "PRODUCT_MANAGER");
    await matrix().revoke("PRODUCT_MANAGER", "orders.read");
  });
  afterAll(async () => {
    await matrix().grant("PRODUCT_MANAGER", "orders.read");
    await t.close();
  });

  it("refuses get_order from the matrix, hands the model no order data, and stores an answer with none of it", async () => {
    const id = await startConversation(t, manager);
    const requestId = nextRequestId("order-unreadable");
    const { answer } = await askOk(
      t,
      manager,
      id,
      `What is on order ${ORDER_NO}?`,
      requestId,
    );
    expect(answer).toMatchObject({
      status: "FAILED",
      text: "",
      errorCode: "refused",
      steps: [{ tool: "get_order", status: "refused" }],
      sources: [],
    });
    const everything = JSON.stringify([
      answer,
      provider.requests.map((r) => r.messages),
    ]);
    expect(everything).not.toContain(EXTERNAL_NO);
    // The only thing the model got back was the refusal itself.
    expect(
      toolResultsIn(provider.requests).map((r) => [r.isError, r.output]),
    ).toEqual([
      [true, "The person you are helping is not allowed to use that tool."],
    ]);

    const events = (await auditEvents(t)).filter(
      (e) => e.traceId === requestId || e.traceId.startsWith(`${requestId}:`),
    );
    expect(events.find((e) => e.action === "ai.tool.refused")).toMatchObject({
      entityId: "get_order",
      changes: { kind: "permission-denied", permission: "orders.read" },
    });
  });
});

describe("the request Spark sends through the gateway", () => {
  let t: TestApp;
  let provider: ScriptedProvider;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    provider = new ScriptedProvider(() => ({ text: "I cannot answer that." }));
    t = await createTestApp({ SPARK_QUESTIONS_PER_MINUTE: "1000" }, [], (b) =>
      b.overrideProvider(LlmProvider).useValue(provider),
    );
    support = await demoSignIn(t, "SUPPORT");
  });
  afterAll(async () => {
    await t.close();
  });

  it("tells the model to answer only from its tools and to say what it cannot do, and offers no tool that writes", async () => {
    const id = await startConversation(t, support);
    await askOk(t, support, id, "What is the weather in Colombo?");
    const request = provider.requests[0];
    expect(request?.feature).toBe("spark");
    // The wording is the sentence a real model reads, not the mock's own reply.
    expect(request?.instructions).toContain(
      "using only the tools you are given",
    );
    expect(request?.instructions).toContain(
      "say plainly that you cannot answer it",
    );
    expect(request?.instructions).toContain(
      "You cannot create, change, approve",
    );
    expect(request?.tools.map((x) => x.name).sort()).toEqual([
      "check_stock",
      "find_documents",
      "find_orders",
      "get_document",
      "get_order",
      "offer_to_open",
      "search_help",
    ]);
  });

  it("offers five tools, none that reads uploads, to a role without documents.upload", async () => {
    const manager = await demoSignIn(t, "PRODUCT_MANAGER");
    const id = await startConversation(t, manager);
    await askOk(t, manager, id, "What is the weather in Colombo?");
    const request = provider.requests.at(-1);
    expect(request?.tools.map((x) => x.name).sort()).toEqual([
      "check_stock",
      "find_orders",
      "get_order",
      "offer_to_open",
      "search_help",
    ]);
  });
});
