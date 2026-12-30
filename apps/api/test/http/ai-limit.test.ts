import { Controller, Get, Inject } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import {
  aiProbeResponseSchema,
  aiUsageTodayResponseSchema,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  singaporeDayStart,
  sparkAskResponseSchema,
  sparkConversationResponseSchema,
  type DocumentStatus,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Authenticated } from "../../src/auth/decorators.js";
import { Database } from "../../src/database/database.js";
import { AiDailyUsageReader } from "../../src/modules/ai/ai-daily-usage.reader.js";
import { LlmGateway } from "../../src/modules/ai/llm-gateway.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { getDocument, postDocument, prismaOf } from "../support/documents.js";
import { FakeChatServer } from "../support/fake-chat-server.js";
import { plainPdf } from "../support/pdf-fixtures.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// The daily ceiling over HTTP (ADR 0089). Rows are placed relative to the
// clock of the run, never on a calendar day. A run that straddles midnight
// Singapore time inside one test could count a row on the wrong side of it.

const PROBE = `${API}/ai/probe`;
const USAGE_TODAY = `${API}/ai/usage-today`;
const CONVERSATIONS = `${API}/spark/conversations`;
const PLAIN_LIMIT_WORDS =
  "The AI service has reached its limit for today. Try again tomorrow, or ask a System admin to raise the limit.";

let counter = 0;
const nextId = (label: string): string =>
  `ai-limit-${label}-${String(++counter)}`;

/** A route that lets the gateway's error escape, to see how the error filter words it. */
@Controller("limit-test")
class LimitTestController {
  constructor(@Inject(ModuleRef) private readonly modules: ModuleRef) {}

  @Get("text")
  @Authenticated()
  async text() {
    const gateway = this.modules.get(LlmGateway, { strict: false });
    return {
      data: await gateway.generateText(
        {
          feature: "limit-test",
          promptVersion: "v1",
          classification: "public",
          origin: "synthetic",
          actor: null,
          traceId: "limit-test",
        },
        { instructions: "Go.", messages: [{ role: "user", text: "q" }] },
      ),
    };
  }
}

async function start(
  server: FakeChatServer,
  env: NodeJS.ProcessEnv,
  override?: Parameters<typeof createTestApp>[2],
) {
  const t = await createTestApp(
    {
      AI_PROVIDER: "openai-compatible",
      AI_BASE_URL: server.baseUrl,
      AI_API_KEY: "sk-marker-limit-6c1d",
      AI_MODEL: "text-model",
      AI_MAX_ATTEMPTS: "1",
      ...env,
    },
    [LimitTestController],
    override,
  );
  return { t, admin: await demoSignIn(t, "SYSTEM_ADMIN") };
}

function probe(t: TestApp, browser: Browser, requestId = nextId("probe")) {
  return call(t, browser, "post", PROBE, {
    csrf: true,
    body: { mode: "text" },
  }).set("X-Request-Id", requestId);
}

const outcomeOf = (res: { body: unknown }) =>
  aiProbeResponseSchema.parse(res.body).data;

const db = (t: TestApp) => t.app.get(Database).client;

const eventsOf = async (t: TestApp, action: string, traceId: string) =>
  (await auditEvents(t)).filter(
    (e) => e.action === action && e.traceId === traceId,
  );

function row(overrides: {
  occurredAt?: Date;
  provider?: string;
  attempts?: number;
  costUsd?: string;
  status?: string;
}) {
  return {
    occurredAt: overrides.occurredAt ?? new Date(),
    feature: "limit-seed",
    provider: overrides.provider ?? "openai-compatible",
    model: "text-model",
    promptVersion: "v1",
    inputTokens: 10,
    outputTokens: 5,
    costUsd: overrides.costUsd ?? "0.0000",
    latencyMs: 20,
    status: overrides.status ?? "ok",
    traceId: nextId("seed"),
    attempts: overrides.attempts ?? 1,
  };
}

describe("a real provider with its call limit at 0", () => {
  let server: FakeChatServer;
  let t: TestApp;
  let admin: Browser;

  beforeAll(async () => {
    await resetTestData();
    server = await FakeChatServer.start();
    ({ t, admin } = await start(server, {
      AI_DAILY_CALL_LIMIT: "0",
      DOCUMENT_READ_ENABLED: "true",
      DOCUMENT_UPLOADS_PER_HOUR: "500",
      DOCUMENT_UPLOADS_PER_DAY: "5000",
    }));
  }, 60_000);
  afterAll(async () => {
    await t.close();
    await server.close();
  });

  it("refuses the probe before anything is sent, and says so in a 200", async () => {
    const id = nextId("zero");
    const res = await probe(t, admin, id);
    expect(res.status).toBe(200);
    expect(outcomeOf(res)).toMatchObject({
      outcome: "refused",
      reasonCode: "daily-call-limit",
      mock: false,
    });
    expect(server.requests).toHaveLength(0);
  });

  it("writes one refused usage row with no request, and exactly one limit event beside the probe's own", async () => {
    const id = nextId("zero-audit");
    await probe(t, admin, id);
    const stored = await db(t).aiUsageRecord.findMany({
      where: { traceId: id },
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      status: "refused",
      reasonCode: "daily-call-limit",
      attempts: 0,
    });
    const refusals = await eventsOf(t, "ai.limit.refused", id);
    expect(refusals).toHaveLength(1);
    expect(refusals[0]?.changes).toMatchObject({
      reasonCode: "daily-call-limit",
      limit: "calls",
      used: "0",
      max: "0",
      feature: "gateway-probe",
    });
    expect(await eventsOf(t, "ai.probe", id)).toHaveLength(1);
  });

  it("answers 429 RATE_LIMITED in plain words, with no figure in the envelope", async () => {
    const res = await call(t, admin, "get", `${API}/limit-test/text`);
    expect(res.status).toBe(429);
    const { error } = errorEnvelopeSchema.parse(res.body);
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.message).toBe(PLAIN_LIMIT_WORDS);
    expect(error.details).toBeNull();
    expect(res.text).not.toMatch(/"(used|max|limit)"/);
    expect(res.text).not.toContain("daily-call-limit");
  });

  it("stores a failed Spark answer as daily-limit, answers 201 and sends nothing", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const made = await call(t, support, "post", CONVERSATIONS, {
      csrf: true,
      body: {},
    });
    const conversation = sparkConversationResponseSchema.parse(made.body).data
      .id;
    const requestId = nextId("spark");
    const res = await call(
      t,
      support,
      "post",
      `${CONVERSATIONS}/${conversation}/messages`,
      { csrf: true, body: { question: "How many orders are held?" } },
    ).set("X-Request-Id", requestId);
    expect(res.status, res.text).toBe(201);
    expect(sparkAskResponseSchema.parse(res.body).data.answer).toMatchObject({
      status: "FAILED",
      errorCode: "daily-limit",
    });
    expect(res.text).not.toContain("daily-call-limit");
    expect(server.requests).toHaveLength(0);
    const failed = (await eventsOf(t, "spark.answer.failed", requestId))[0];
    expect(failed?.changes).toMatchObject({
      errorCode: "daily-limit",
      outcome: "refused",
      reasonCode: "daily-call-limit",
    });
  });

  it("ends the fields job FAILED with ai_daily_limit, retryable, once, with nothing sent", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const res = await postDocument(t, support, Buffer.from(await plainPdf()), {
      attested: true,
    });
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    const failed = await vi.waitFor(
      async () => {
        const got = await getDocument(t, support, id);
        const view = documentViewResponseSchema.parse(got.body).data;
        const wanted: DocumentStatus[] = ["FAILED"];
        expect(wanted).toContain(view.status);
        return view;
      },
      { timeout: 25_000, interval: 150 },
    );
    expect(failed).toMatchObject({
      reasonCode: "ai_daily_limit",
      canRetry: true,
    });
    expect(server.requests).toHaveLength(0);
    // A refusal is the job's answer, so the queue does not retry it in a loop.
    await new Promise((resolve) => setTimeout(resolve, 600));
    const used = await prismaOf(t).aiUsageRecord.count({
      where: { documentId: id },
    });
    expect(used).toBe(1);
  });

  it("shows the System admin today's figures, and refuses everyone else", async () => {
    const res = await call(t, admin, "get", USAGE_TODAY);
    expect(res.status).toBe(200);
    expect(aiUsageTodayResponseSchema.parse(res.body).data).toMatchObject({
      mock: false,
      readable: true,
      callLimit: 0,
      costLimitUsd: "5.00",
      costEstimated: false,
      priceInputUsdPerMtok: "0",
      priceOutputUsdPerMtok: "0",
    });
    expect((await call(t, null, "get", USAGE_TODAY)).status).toBe(401);
    const support = await demoSignIn(t, "SUPPORT");
    expect((await call(t, support, "get", USAGE_TODAY)).status).toBe(403);
  });
});

describe("a real provider with its call limit at 1", () => {
  let server: FakeChatServer;
  let t: TestApp;
  let admin: Browser;

  beforeAll(async () => {
    await resetTestData();
    server = await FakeChatServer.start();
    ({ t, admin } = await start(server, { AI_DAILY_CALL_LIMIT: "1" }));
  }, 60_000);
  afterAll(async () => {
    await t.close();
    await server.close();
  });

  it("does not count a call from before Singapore midnight, and refuses once today's one is made", async () => {
    const midnight = singaporeDayStart(new Date());
    await db(t).aiUsageRecord.create({
      data: row({ occurredAt: new Date(midnight.getTime() - 1) }),
    });
    server.reply({
      kind: "completion",
      content: "ok",
      usage: { promptTokens: 1, completionTokens: 1 },
    });
    expect(outcomeOf(await probe(t, admin)).outcome).toBe("ok");
    const second = await probe(t, admin);
    expect(outcomeOf(second)).toMatchObject({
      outcome: "refused",
      reasonCode: "daily-call-limit",
    });
    expect(server.requests).toHaveLength(1);
  });
});

describe("a real provider with its call limit at 2", () => {
  let server: FakeChatServer;
  let t: TestApp;
  let admin: Browser;

  beforeAll(async () => {
    await resetTestData();
    server = await FakeChatServer.start();
    ({ t, admin } = await start(server, { AI_DAILY_CALL_LIMIT: "2" }));
  }, 60_000);
  afterAll(async () => {
    await t.close();
    await server.close();
  });

  it("allows a call after one earlier call, leaving out refused rows and mock rows, then refuses at two", async () => {
    await db(t).aiUsageRecord.createMany({
      data: [
        row({}),
        row({ attempts: 0, status: "refused" }),
        row({ attempts: 0, status: "refused" }),
        row({ provider: "mock" }),
      ],
    });
    server.reply({
      kind: "completion",
      content: "ok",
      usage: { promptTokens: 1, completionTokens: 1 },
    });
    expect(outcomeOf(await probe(t, admin)).outcome).toBe("ok");
    expect(outcomeOf(await probe(t, admin))).toMatchObject({
      outcome: "refused",
      reasonCode: "daily-call-limit",
    });
  });
});

describe("a real provider with its cost limit reached", () => {
  let server: FakeChatServer;
  let t: TestApp;
  let admin: Browser;

  beforeAll(async () => {
    await resetTestData();
    server = await FakeChatServer.start();
    ({ t, admin } = await start(server, {
      AI_DAILY_COST_LIMIT_USD: "0.01",
      AI_PRICE_INPUT_USD_PER_MTOK: "1",
    }));
  }, 60_000);
  afterAll(async () => {
    await t.close();
    await server.close();
  });

  it("refuses once the day's estimated cost reaches the limit, and shows it to the admin", async () => {
    await db(t).aiUsageRecord.create({ data: row({ costUsd: "0.0100" }) });
    const res = await probe(t, admin);
    expect(outcomeOf(res)).toMatchObject({
      outcome: "refused",
      reasonCode: "daily-cost-limit",
    });
    expect(server.requests).toHaveLength(0);
    const today = await call(t, admin, "get", USAGE_TODAY);
    expect(aiUsageTodayResponseSchema.parse(today.body).data).toMatchObject({
      calls: 1,
      costUsd: "0.0100",
      costLimitUsd: "0.01",
      costEstimated: true,
      priceInputUsdPerMtok: "1",
      priceOutputUsdPerMtok: "0",
    });
  });
});

describe("a real provider whose day's use cannot be read", () => {
  let server: FakeChatServer;
  let t: TestApp;
  let admin: Browser;

  beforeAll(async () => {
    await resetTestData();
    server = await FakeChatServer.start();
    ({ t, admin } = await start(server, {}, (builder) =>
      builder.overrideProvider(AiDailyUsageReader).useValue({
        today: () => Promise.reject(new Error("usage store down")),
      }),
    ));
  }, 60_000);
  afterAll(async () => {
    await t.close();
    await server.close();
  });

  it("refuses the call, and the admin's view says it could not read", async () => {
    server.reply({
      kind: "completion",
      content: "ok",
      usage: { promptTokens: 1, completionTokens: 1 },
    });
    const res = await probe(t, admin);
    expect(outcomeOf(res)).toMatchObject({
      outcome: "refused",
      reasonCode: "daily-usage-unreadable",
    });
    expect(server.requests).toHaveLength(0);
    const today = await call(t, admin, "get", USAGE_TODAY);
    expect(today.status).toBe(200);
    expect(aiUsageTodayResponseSchema.parse(today.body).data).toMatchObject({
      readable: false,
      calls: 0,
    });
  });
});

describe("the mock provider with its call limit at 0", () => {
  let t: TestApp;
  let admin: Browser;
  const today = vi.fn(() => Promise.reject(new Error("must never be read")));

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({ AI_DAILY_CALL_LIMIT: "0" }, [], (builder) =>
      builder.overrideProvider(AiDailyUsageReader).useValue({ today }),
    );
    admin = await demoSignIn(t, "SYSTEM_ADMIN");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("is never limited, and never reads the day's use", async () => {
    const res = await probe(t, admin);
    expect(outcomeOf(res)).toMatchObject({ outcome: "ok", mock: true });
    expect(today).not.toHaveBeenCalled();
    const view = await call(t, admin, "get", USAGE_TODAY);
    expect(aiUsageTodayResponseSchema.parse(view.body).data).toMatchObject({
      mock: true,
      readable: true,
      calls: 0,
    });
    expect(today).not.toHaveBeenCalled();
  });
});
