import { randomUUID } from "node:crypto";
import {
  sparkConversationDetailResponseSchema,
  type SparkAskResult,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  LlmProvider,
  type AiStepResult,
} from "../../src/modules/ai/domain/llm-provider.js";
import { unfenced } from "../../src/modules/spark/spark-mock-answers.js";
import {
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import {
  DOCUMENTS_PATH,
  makePdf,
  postDocument,
  prismaOf,
} from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import {
  CONVERSATIONS,
  ScriptedProvider,
  askOk,
  nextRequestId,
  startConversation,
  toolResultsIn,
} from "../support/spark.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// ADR 0108: what offer_to_open lets through the real app, as the asking person,
// and what is stored with the answer. The model is scripted to ask for exactly
// the places each test names. Synthetic data only; no key is used.

const dataset = syntheticDataset();
const ORDER = dataset.orders[0]?.header.no ?? "";
const CUSTOMER = dataset.customers[0]?.no ?? "";
const VENDOR = dataset.vendors[0]?.no ?? "";
const ITEM = dataset.items[0]?.no ?? "";
const NO_SUCH = "0198f2c8-0000-7000-8000-000000000000";
const FILE_NAME = "synthetic-po.pdf";

type Input = Readonly<Record<string, string>>;

describe("Spark offers to open a place", () => {
  let t: TestApp;
  let provider: ScriptedProvider;
  let support: Browser;
  let other: Browser;
  let warehouse: Browser;
  /** What the model asks for in the next question. */
  let plan: readonly Input[] = [];

  beforeAll(async () => {
    await resetTestData();
    provider = new ScriptedProvider((request): Partial<AiStepResult> => {
      if (toolResultsIn([request]).length > 0) return { text: "Here." };
      return {
        toolCalls: plan.map((input, index) => ({
          id: `open-${String(index)}`,
          name: "offer_to_open",
          input,
        })),
      };
    });
    t = await createTestApp(
      {
        DOCUMENT_UPLOADS_PER_HOUR: "500",
        DOCUMENT_UPLOADS_PER_DAY: "5000",
        SPARK_QUESTIONS_PER_MINUTE: "1000",
      },
      [],
      (builder) => builder.overrideProvider(LlmProvider).useValue(provider),
    );
    support = await demoSignIn(t, "SUPPORT");
    other = await demoSignIn(t, "SUPPORT");
    warehouse = await demoSignIn(t, "WAREHOUSE");
  });
  afterAll(async () => {
    await t.close();
  });

  /** Asks in a new conversation and returns the answer with what the model was told. */
  async function ask(browser: Browser, inputs: readonly Input[]) {
    plan = inputs;
    provider.requests.length = 0;
    const id = await startConversation(t, browser);
    const requestId = nextRequestId("open");
    const { answer }: SparkAskResult = await askOk(
      t,
      browser,
      id,
      "Open what I named.",
      requestId,
    );
    const told = toolResultsIn(provider.requests).map((part) =>
      unfenced(part.output),
    ) as { offered: boolean; reason?: string }[];
    return { id, requestId, answer, told };
  }

  async function storedMessages(browser: Browser, id: string) {
    const res = await call(t, browser, "get", `${CONVERSATIONS}/${id}`);
    expect(res.status, res.text).toBe(200);
    return sparkConversationDetailResponseSchema.parse(res.body).data.messages;
  }

  async function rowsFor(requestId: string, action: string) {
    return (await auditEvents(t)).filter(
      (event) =>
        event.action === action &&
        (event.traceId === requestId ||
          event.traceId.startsWith(`${requestId}:`)),
    );
  }

  async function upload(browser: Browser): Promise<string> {
    const res = await postDocument(t, browser, makePdf(randomUUID()), {
      attested: true,
      fileName: FILE_NAME,
    });
    expect(res.status, res.text).toBe(202);
    return (res.body as { data: { id: string } }).data.id;
  }

  it("keeps each record the person may open, three at most, and reads them back with the conversation", async () => {
    const { id, answer, told } = await ask(support, [
      { place: "order", id: ORDER, tab: "checks" },
      { place: "customer", id: CUSTOMER },
      { place: "item", id: ITEM },
      { place: "vendor", id: VENDOR },
    ]);
    const opens = [
      { place: "order", id: ORDER, tab: "checks" },
      { place: "customer", id: CUSTOMER },
      { place: "item", id: ITEM },
    ];
    expect(answer.status).toBe("OK");
    expect(answer.opens).toEqual(opens);
    expect(told.map((result) => result.reason ?? "offered")).toEqual([
      "offered",
      "offered",
      "offered",
      "too_many",
    ]);
    // A button is not a record Spark looked at.
    expect(answer.sources).toEqual([]);
    const [question, stored] = await storedMessages(support, id);
    expect(question?.opens).toEqual([]);
    expect(stored?.opens).toEqual(opens);
  });

  it("offers a vendor and a page, and answers an unknown number with not_found", async () => {
    const { answer, told } = await ask(support, [
      { place: "vendor", id: VENDOR },
      { place: "order", id: "SO-NOPE-1" },
      { place: "orders" },
    ]);
    expect(answer.status).toBe("OK");
    expect(answer.opens).toEqual([
      { place: "vendor", id: VENDOR },
      { place: "orders" },
    ]);
    expect(told.map((result) => result.reason ?? "offered")).toEqual([
      "offered",
      "not_found",
      "offered",
    ]);
  });

  it("refuses a page the role may not open, without failing the answer, and audits it", async () => {
    const { requestId, answer, told } = await ask(warehouse, [
      { place: "roles" },
    ]);
    expect(told).toEqual([
      expect.objectContaining({ offered: false, reason: "no_access" }),
    ]);
    expect(answer.status).toBe("OK");
    expect(answer.opens).toEqual([]);
    expect(answer.steps).toEqual([{ tool: "offer_to_open", status: "ran" }]);
    const rows = await rowsFor(requestId, "ai.tool.refused");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entityType: "AiTool",
      entityId: "offer_to_open",
      changes: {
        kind: "permission-denied",
        permission: "roles.read",
        feature: "spark",
      },
    });
  });

  it("offers the person's own upload by its name, and writes the row that says so", async () => {
    const mine = await upload(support);
    const { requestId, answer } = await ask(support, [
      { place: "document", id: mine },
    ]);
    expect(answer.opens).toEqual([
      { place: "document", id: mine, name: FILE_NAME },
    ]);
    const rows = await rowsFor(requestId, "spark.document.offered");
    expect(rows.map((row) => row.entityId)).toEqual([mine]);
  });

  it("answers another person's upload, a deleted one and an unknown id the same way", async () => {
    const theirs = await upload(support);
    const gone = await upload(other);
    const deleted = await call(
      t,
      other,
      "delete",
      `${DOCUMENTS_PATH}/${gone}`,
      { csrf: true },
    );
    expect(deleted.status, deleted.text).toBeLessThan(300);
    const results = [];
    for (const documentId of [theirs, gone, NO_SUCH]) {
      const { answer, told } = await ask(other, [
        { place: "document", id: documentId },
      ]);
      expect(answer.opens).toEqual([]);
      expect(answer.status).toBe("OK");
      expect(JSON.stringify(answer)).not.toContain(FILE_NAME);
      results.push(told);
    }
    expect(results[0]).toEqual([
      expect.objectContaining({ offered: false, reason: "not_found" }),
    ]);
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });

  it("does not blame the role for an upload nobody stated to be synthetic", async () => {
    const res = await postDocument(t, support, makePdf(randomUUID()), {
      attested: false,
      fileName: FILE_NAME,
    });
    expect(res.status, res.text).toBe(202);
    const real = (res.body as { data: { id: string } }).data.id;
    const { requestId, answer, told } = await ask(support, [
      { place: "document", id: real },
    ]);
    expect(told).toEqual([
      expect.objectContaining({ offered: false, reason: "not_offered" }),
    ]);
    expect(answer.opens).toEqual([]);
    expect(JSON.stringify(answer)).not.toContain(FILE_NAME);
    expect(await rowsFor(requestId, "spark.document.offered")).toEqual([]);
  });

  it("reads a message written before the column as offering nothing, and drops a place it no longer knows", async () => {
    const id = await startConversation(t, support);
    const messageId = randomUUID();
    // The column is not named: this is what a row from before the migration holds.
    await prismaOf(t).$executeRaw`
      INSERT INTO "SparkMessage"
        ("id", "conversationId", "seq", "role", "content", "actorRole", "traceId")
      VALUES
        (${messageId}::uuid, ${id}::uuid, 1, 'ASSISTANT', 'An old answer.', 'SUPPORT', 'old-row')
    `;
    expect((await storedMessages(support, id))[0]?.opens).toEqual([]);

    await prismaOf(t).$executeRaw`
      UPDATE "SparkMessage"
      SET "opens" = '[{"place":"messages"},{"place":"orders"}]'::jsonb
      WHERE "id" = ${messageId}::uuid
    `;
    expect((await storedMessages(support, id))[0]?.opens).toEqual([
      { place: "orders" },
    ]);
  });
});

describe("Spark offers to open a place, answering through the offline mock", () => {
  let t: TestApp;
  let support: Browser;
  let warehouse: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      DOCUMENT_UPLOADS_PER_HOUR: "500",
      DOCUMENT_UPLOADS_PER_DAY: "5000",
      SPARK_QUESTIONS_PER_MINUTE: "1000",
    });
    support = await demoSignIn(t, "SUPPORT");
    warehouse = await demoSignIn(t, "WAREHOUSE");
  });
  afterAll(async () => {
    await t.close();
  });

  async function answerTo(browser: Browser, question: string) {
    const id = await startConversation(t, browser);
    return (await askOk(t, browser, id, question)).answer;
  }

  it("offers a page and an order's tab, and says that it opened nothing", async () => {
    const page = await answerTo(support, "Open the orders page");
    expect(page.status).toBe("OK");
    expect(page.opens).toEqual([{ place: "orders" }]);
    expect(page.steps).toEqual([{ tool: "offer_to_open", status: "ran" }]);
    expect(page.sources).toEqual([]);
    expect(page.text).toContain("I have not opened anything");
    const tab = await answerTo(support, `Open ${ORDER}, the checks`);
    expect(tab.opens).toEqual([{ place: "order", id: ORDER, tab: "checks" }]);
  });

  it("refuses the roles page to Warehouse in words, with no button", async () => {
    const answer = await answerTo(warehouse, "Open the roles page");
    expect(answer.status).toBe("OK");
    expect(answer.opens).toEqual([]);
    expect(answer.text).toBe(
      "Your role may not open that, so I added no button.",
    );
  });

  it("lists the person's uploads and offers the newest one", async () => {
    const res = await postDocument(t, support, makePdf(randomUUID()), {
      attested: true,
      fileName: FILE_NAME,
    });
    expect(res.status, res.text).toBe(202);
    const mine = (res.body as { data: { id: string } }).data.id;
    const answer = await answerTo(support, "Open my last upload");
    expect(answer.steps).toEqual([
      { tool: "find_documents", status: "ran" },
      { tool: "offer_to_open", status: "ran" },
    ]);
    expect(answer.opens).toEqual([
      { place: "document", id: mine, name: FILE_NAME },
    ]);
  });
});
