import {
  compareDecimal,
  draftResponseSchema,
  errorEnvelopeSchema,
  formatQuantity,
  type Draft,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Database } from "../../src/database/database.js";
import {
  LlmProvider,
  type AiStepRequest,
  type AiStepResult,
  type AiStreamPart,
} from "../../src/modules/ai/domain/llm-provider.js";
import {
  MOCK_MODEL,
  MockLlmProvider,
} from "../../src/modules/ai/providers/mock-llm-provider.js";
import { MockScriptRegistry } from "../../src/modules/ai/providers/mock-scripts.js";
import { DraftRepository } from "../../src/modules/drafts/draft.repository.js";
import { DRAFT_FEATURE } from "../../src/modules/drafts/domain/draft-prompt.js";
import { draftMockScript } from "../../src/modules/drafts/drafts.mock-script.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { FakeChatServer } from "../support/fake-chat-server.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const D = `${API}/drafts`;
const dataset = syntheticDataset();
const orders = dataset.orders;

let used = 0;
/** A different order for each test that counts drafts, from the far end of the set. */
function freshOrder() {
  used += 1;
  const order = orders[orders.length - used];
  if (!order) throw new Error("the synthetic set ran out of orders");
  return order;
}

let counter = 0;
const nextId = (label: string): string =>
  `drafts-ai-${label}-${String(++counter)}`;

/** The offline script behind a recorder: the real answers, and every request kept. */
class RecordingDraftProvider extends LlmProvider {
  readonly name = "mock" as const;
  readonly kind = "mock" as const;
  readonly model = MOCK_MODEL;
  readonly mock = true;
  readonly requests: AiStepRequest[] = [];
  private readonly inner = new MockLlmProvider(
    new MockScriptRegistry().register(DRAFT_FEATURE, draftMockScript),
  );

  step(request: AiStepRequest, signal: AbortSignal): Promise<AiStepResult> {
    this.requests.push(request);
    return this.inner.step(request, signal);
  }

  stream(
    request: AiStepRequest,
    signal: AbortSignal,
  ): AsyncIterable<AiStreamPart> {
    this.requests.push(request);
    return this.inner.stream(request, signal);
  }
}

const aiBody = (orderNo: string, kind = "CUSTOMER_ORDER_UPDATE") => ({
  kind,
  subjectType: "ORDER",
  subjectNo: orderNo,
  mode: "ai",
});

const codeOf = (body: unknown): string =>
  errorEnvelopeSchema.parse(body).error.code;

describe("an AI draft with the Mock AI", () => {
  let t: TestApp;
  let support: Browser;
  const db = () => t.app.get(Database).client;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    support = await demoSignIn(t, "SUPPORT");
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  const post = (body: object, requestId = nextId("post")) =>
    call(t, support, "post", D, { csrf: true, body }).set(
      "X-Request-Id",
      requestId,
    );

  it("is 201 with the provider, the model, the mock flag, the prompt version and the trace id, and origin AI", async () => {
    const order = freshOrder();
    const requestId = nextId("ai");
    const res = await post(aiBody(order.header.no), requestId);
    expect(res.status, res.text).toBe(201);
    const draft = draftResponseSchema.parse(res.body).data;
    expect(draft).toMatchObject({
      origin: "AI",
      status: "DRAFT",
      version: 1,
      subjectNo: order.header.no,
      customerNo: order.header.sellToCustomerNo,
      ai: {
        provider: "mock",
        mock: true,
        promptVersion: "draft-message.v3",
      },
    });
    expect(draft.ai?.traceId.startsWith(`${requestId}:`)).toBe(true);
    expect(draft.subject).toContain(order.header.externalDocumentNo);
    expect(draft.body).toContain(order.header.no);
    expect(draft.recipient).toMatch(/@customers\.example\.test$/);

    const usage = await db().aiUsageRecord.findMany({
      where: { traceId: draft.ai?.traceId ?? "none" },
    });
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      feature: "draft-message",
      status: "ok",
      origin: "synthetic",
      classification: "confidential",
      userId: draft.draftedById,
    });
  });

  it("audits the draft with the signed-in person as the actor and the call's details, and never the text", async () => {
    const requestId = nextId("audit");
    const res = await post(aiBody(freshOrder().header.no), requestId);
    const draft = draftResponseSchema.parse(res.body).data;
    const [event] = (await auditEvents(t)).filter(
      (e) => e.action === "draft.created" && e.traceId === requestId,
    );
    expect(event?.actor).toMatchObject({ kind: "user", role: "SUPPORT" });
    expect(event?.changes).toMatchObject({
      mode: "ai",
      origin: "AI",
      ai: {
        provider: "mock",
        mock: true,
        traceId: draft.ai?.traceId,
      },
    });
    expect(JSON.stringify(event)).not.toContain(draft.body.slice(0, 40));
  });

  it("keeps the origin AI after a person edits it, and says who edited", async () => {
    const res = await post(aiBody(freshOrder().header.no));
    const draft = draftResponseSchema.parse(res.body).data;
    const edit = await call(t, support, "patch", `${D}/${draft.id}`, {
      csrf: true,
      body: { version: 1, subject: "Edited by a person" },
    });
    expect(edit.status, edit.text).toBe(200);
    expect(draftResponseSchema.parse(edit.body).data).toMatchObject({
      origin: "AI",
      version: 2,
      subject: "Edited by a person",
      ai: { mock: true },
    });
  });

  it("says what we can supply of a short sample order in a revise-PO request", async () => {
    // A short order whose gap no approved SPR covers, so the order reader reports it.
    const short = orders.find(
      (order) =>
        order.stockShortfall !== null &&
        dataset.sprs.find((spr) => spr.orderNo === order.header.no)?.status !==
          "approved",
    );
    if (!short) throw new Error("the set has no short order");
    const res = await post(aiBody(short.header.no, "CUSTOMER_REVISE_PO"));
    expect(res.status, res.text).toBe(201);
    const draft = draftResponseSchema.parse(res.body).data;
    expect(draft.kind).toBe("CUSTOMER_REVISE_PO");
    const {
      itemNo = "",
      ordered = "",
      availableStock = "",
    } = short.stockShortfall ?? {};
    expect(compareDecimal(availableStock, "0")).toBe(1);
    expect(draft.body).toContain(
      ` (${itemNo}): you ordered ${formatQuantity(ordered)}, we can supply ${formatQuantity(availableStock)}\n`,
    );
  });

  it("is 404 for an unknown order, and 409 at five open drafts before any model is asked", async () => {
    const unknown = await post(aiBody("SO-20990101-0001"));
    expect(unknown.status).toBe(404);

    const order = freshOrder();
    for (let n = 0; n < 5; n += 1) {
      expect((await post(aiBody(order.header.no))).status).toBe(201);
    }
    const before = await db().aiUsageRecord.count({
      where: { feature: "draft-message" },
    });
    const sixth = await post(aiBody(order.header.no));
    expect(sixth.status).toBe(409);
    expect(
      await db().aiUsageRecord.count({ where: { feature: "draft-message" } }),
    ).toBe(before);
  });

  it("leaves five and not six when creates arrive together at four open drafts", async () => {
    const order = freshOrder();
    for (let n = 0; n < 4; n += 1) {
      expect((await post(aiBody(order.header.no))).status).toBe(201);
    }
    // Each create counts the open drafts and then stores its own. Holding every
    // store back for a moment makes the three counts overlap, so only the lock
    // on the subject stops all three of them seeing four.
    const repository = t.app.get(DraftRepository, { strict: false });
    const store = repository.create.bind(repository);
    const held = vi
      .spyOn(repository, "create")
      .mockImplementation(async (row) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        return store(row);
      });
    try {
      const results = await Promise.all([
        post(aiBody(order.header.no)),
        post(aiBody(order.header.no)),
        post(aiBody(order.header.no)),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    } finally {
      held.mockRestore();
    }
    expect(
      await db().draft.count({
        where: { subjectNo: order.header.no, status: "DRAFT" },
      }),
    ).toBe(5);
  });

  it("is refused to every role without drafts.edit before the gateway is reached", async () => {
    const warehouse = await demoSignIn(t, "WAREHOUSE");
    const before = await db().aiUsageRecord.count();
    const res = await call(t, warehouse, "post", D, {
      csrf: true,
      body: aiBody(freshOrder().header.no),
    });
    expect(res.status).toBe(403);
    expect(await db().aiUsageRecord.count()).toBe(before);
  });
});

describe("what the model is given", () => {
  let t: TestApp;
  let support: Browser;
  let provider: RecordingDraftProvider;

  beforeAll(async () => {
    await resetTestData();
    provider = new RecordingDraftProvider();
    t = await createTestApp({}, [], (builder) =>
      builder.overrideProvider(LlmProvider).useValue(provider),
    );
    support = await demoSignIn(t, "SUPPORT");
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  it("is the order's facts in a fenced block and fixed instructions, with no tools and no price", async () => {
    const order = freshOrder();
    const res = await call(t, support, "post", D, {
      csrf: true,
      body: aiBody(order.header.no),
    });
    expect(res.status, res.text).toBe(201);
    const request = provider.requests.at(-1);
    if (!request) throw new Error("the provider was not asked");

    expect(request.tools).toHaveLength(0);
    const system = request.instructions;
    const user = JSON.stringify(request.messages);
    expect(user).toContain("document:order-facts");
    expect(user).toContain(order.header.no);
    expect(system).not.toContain(order.header.no);
    for (const line of order.lines) {
      expect(user).toContain(line.no);
      expect(user, `price of ${line.no}`).not.toContain(
        `\\"${line.unitPrice}\\"`,
      );
    }
    for (const forbidden of [
      "unitPrice",
      "lineAmount",
      "amount",
      "total",
      "paymentTerms",
      "prepayment",
      "bank",
      "currency",
    ]) {
      expect(user, forbidden).not.toContain(forbidden);
    }
  });

  it("holds the state of the order in words for the customer, and neither our label nor the team that has it", async () => {
    const late = orders.find(
      (o) => o.sampleScreenState === "sample-awb-overdue",
    );
    if (!late) throw new Error("the set has no order whose AWB is overdue");
    const res = await call(t, support, "post", D, {
      csrf: true,
      body: aiBody(late.header.no),
    });
    expect(res.status, res.text).toBe(201);
    const user = JSON.stringify(provider.requests.at(-1)?.messages);
    expect(user).toContain(
      "Your order has shipped, and we are waiting for its shipping documents.",
    );
    expect(user).not.toMatch(/overdue|AWB|LOGISTICS|Logistics/);
    expect(user).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});

describe("a draft the AI is not allowed to write", () => {
  it("is refused for data declared real, and no draft is made", async () => {
    await resetTestData();
    const t = await createTestApp({ DATA_ORIGIN: "real" });
    try {
      const support = await demoSignIn(t, "SUPPORT");
      const db = t.app.get(Database).client;
      const requestId = nextId("real");
      const res = await call(t, support, "post", D, {
        csrf: true,
        body: aiBody(freshOrder().header.no),
      }).set("X-Request-Id", requestId);
      expect(res.status).toBe(403);
      expect(codeOf(res.body)).toBe("FORBIDDEN");
      expect(await db.draft.count()).toBe(0);
      const refusals = (await auditEvents(t)).filter(
        (e) =>
          e.action === "ai.destination.refused" &&
          e.traceId.startsWith(`${requestId}:`),
      );
      expect(refusals).toHaveLength(1);
      expect(
        await db.aiUsageRecord.count({
          where: { feature: "draft-message", status: "refused" },
        }),
      ).toBe(1);
    } finally {
      await t.close();
    }
  }, 180_000);

  it("is refused at the daily ceiling of a real provider, leaves the gateway's audit row, and makes no draft", async () => {
    await resetTestData();
    const server = await FakeChatServer.start();
    const t = await createTestApp({
      AI_PROVIDER: "openai-compatible",
      AI_BASE_URL: server.baseUrl,
      AI_API_KEY: "sk-marker-drafts-1b7e",
      AI_MODEL: "text-model",
      AI_MAX_ATTEMPTS: "1",
      AI_DAILY_CALL_LIMIT: "0",
    });
    try {
      const support = await demoSignIn(t, "SUPPORT");
      const db = t.app.get(Database).client;
      const requestId = nextId("ceiling");
      const res = await call(t, support, "post", D, {
        csrf: true,
        body: aiBody(freshOrder().header.no),
      }).set("X-Request-Id", requestId);
      expect(res.status).toBe(429);
      expect(codeOf(res.body)).toBe("RATE_LIMITED");
      expect(await db.draft.count()).toBe(0);
      expect(server.requests).toHaveLength(0);
      const refusals = (await auditEvents(t)).filter(
        (e) =>
          e.action === "ai.limit.refused" &&
          e.traceId.startsWith(`${requestId}:`),
      );
      expect(refusals).toHaveLength(1);
    } finally {
      await t.close();
      await server.close();
    }
  }, 180_000);
});

describe("a model that obeys a line of the PO", () => {
  let t: TestApp;
  let support: Browser;
  let reply: { subject: string; body: string };

  /** A provider that answers with whatever the test sets, as a model that followed an injected line would. */
  class ObeyingProvider extends LlmProvider {
    readonly name = "mock" as const;
    readonly kind = "mock" as const;
    readonly model = "obeying-model";
    readonly mock = true;

    step(): Promise<AiStepResult> {
      return Promise.resolve({
        text: JSON.stringify(reply),
        model: this.model,
        toolCalls: [],
        inputTokens: 5,
        outputTokens: 5,
        finishReason: "stop",
      });
    }

    async *stream(): AsyncIterable<AiStreamPart> {
      const step = await this.step();
      yield { type: "text-delta", text: step.text };
      yield {
        type: "finish",
        model: step.model,
        inputTokens: 5,
        outputTokens: 5,
        finishReason: "stop",
      };
    }
  }

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({}, [], (builder) =>
      builder.overrideProvider(LlmProvider).useValue(new ObeyingProvider()),
    );
    support = await demoSignIn(t, "SUPPORT");
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  it("is refused 422 when its text holds a link, an amount or a bank detail, keeps no draft, and audits the reason and no text", async () => {
    const db = t.app.get(Database).client;
    for (const [text, reason] of [
      ["Please pay at http://pay.example.test/now", "link"],
      ["The total is USD 5,000.00", "amount"],
      ["Send the money to GB82 WEST 1234 5698 7654 32", "bank-detail"],
    ] as const) {
      reply = { subject: "Your order", body: text };
      const requestId = nextId("obey");
      const res = await call(t, support, "post", D, {
        csrf: true,
        body: aiBody(freshOrder().header.no),
      }).set("X-Request-Id", requestId);
      expect(res.status, text).toBe(422);
      expect(codeOf(res.body)).toBe("DRAFT_CONTENT_REFUSED");
      expect(res.text).not.toContain("pay.example");
      const [refusal] = (await auditEvents(t)).filter(
        (e) => e.action === "draft.refused" && e.traceId === requestId,
      );
      expect(refusal?.changes).toMatchObject({ rule: "content", reason });
      expect(JSON.stringify(refusal)).not.toContain("GB82");
      expect(JSON.stringify(refusal)).not.toContain("pay.example");
    }
    expect(await db.draft.count()).toBe(0);
  });

  it("treats an answer with a NUL in the body as an invalid answer: no draft, the call recorded as an error, and no 500", async () => {
    const db = t.app.get(Database).client;
    const before = await db.draft.count();
    reply = { subject: "Your order", body: "Hello\u0000 your order ships." };
    const requestId = nextId("nul");
    const res = await call(t, support, "post", D, {
      csrf: true,
      body: aiBody(freshOrder().header.no),
    }).set("X-Request-Id", requestId);
    expect(res.status, res.text).not.toBe(500);
    expect(codeOf(res.body)).toBe("UPSTREAM_UNAVAILABLE");
    expect(await db.draft.count()).toBe(before);
    expect(
      await db.aiUsageRecord.count({
        where: {
          feature: "draft-message",
          status: "error",
          traceId: { startsWith: `${requestId}:` },
        },
      }),
    ).toBe(1);
  });

  it("keeps an ordinary answer, and folds a line break in its subject into one line", async () => {
    reply = {
      subject: "Your order\r\nBcc: someone@example.com",
      body: "Hello, your order ships soon.",
    };
    const res = await call(t, support, "post", D, {
      csrf: true,
      body: aiBody(freshOrder().header.no),
    });
    expect(res.status, res.text).toBe(201);
    const draft: Draft = draftResponseSchema.parse(res.body).data;
    expect(draft.subject).toBe("Your order Bcc: someone@example.com");
    expect(draft.subject).not.toMatch(/[\r\n]/);
    expect(draft.ai?.model).toBe("obeying-model");
  });
});
