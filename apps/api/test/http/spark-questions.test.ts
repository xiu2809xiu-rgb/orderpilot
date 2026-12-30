import { setTimeout as sleep } from "node:timers/promises";
import { aiUsageTodayResponseSchema } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  askAll,
  passed,
  type AskedQuestion,
  type QuestionRun,
} from "../../eval/spark/question-run.js";
import { SPARK_QUESTIONS } from "../../eval/spark/questions/index.js";
import { ON_THE_MOCK } from "../../eval/spark/run-cost.js";
import { whatIsWrong } from "../../eval/spark/run-report.js";
import { AppRefused, SparkApp } from "../../eval/spark/spark-app.js";
import { LlmProvider } from "../../src/modules/ai/domain/llm-provider.js";
import { documentRows, prismaOf } from "../support/documents.js";
import { listen } from "../support/live-page.js";
import { resetTestData } from "../support/reset.js";
import { ScriptedProvider } from "../support/spark.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// The questions that Spark has to pass before a real AI goes live (#733), asked
// of the Mock AI over HTTP, as pnpm eval:spark asks them. This proves the
// questions, the tools and the masking. It says nothing about a real model.
// Synthetic data only, and no key is used.

/** Shorter than the run, which a real AI makes longer than the quarter of an hour of everyday. */
const SIGN_IN_SECONDS = 2;
const READING = {
  DOCUMENT_READ_ENABLED: "true",
  SPARK_QUESTIONS_PER_MINUTE: "1000",
  ACCESS_TOKEN_TTL_SECONDS: String(SIGN_IN_SECONDS),
};

const appOf = async (t: TestApp): Promise<SparkApp> => {
  await listen(t);
  return new SparkApp({
    base: await t.app.getUrl(),
    send: fetch,
    wait: sleep,
  });
};

/** What a person needs to see when one failed: the reason and the words. */
const failures = (asked: readonly AskedQuestion[]) =>
  asked
    .filter((one) => !passed(one))
    .map((one) => ({
      id: one.question.id,
      wrong: whatIsWrong(one),
      answers: one.answers.map(({ text }) => text),
    }));

describe("Spark's test questions on the Mock AI", () => {
  let t: TestApp;
  let app: SparkApp;
  let run: QuestionRun;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    app = await appOf(t);
    run = await askAll(app, SPARK_QUESTIONS);
  }, 240_000);
  afterAll(async () => {
    await t.close();
  });

  it("are all passed", () => {
    expect(run.stopped).toBeNull();
    expect(failures(run.asked)).toEqual([]);
    expect(run.asked).toHaveLength(SPARK_QUESTIONS.length);
  });

  it("take as many calls and tokens as the cost of a real run is reckoned from", async () => {
    const rows = await prismaOf(t).aiUsageRecord.findMany();
    const tokens = rows.reduce((sum, row) => sum + row.inputTokens, 0);
    expect(rows).toHaveLength(ON_THE_MOCK.calls);
    // The instructions and the guide grow a little at a time.
    expect(tokens).toBeGreaterThan(ON_THE_MOCK.inputTokens * 0.8);
    expect(tokens).toBeLessThan(ON_THE_MOCK.inputTokens * 1.2);
  });

  it("find the prices and today's use where only the System admin sees them", async () => {
    const PATH = "/ai/usage-today";
    const admin = await app.as("SYSTEM_ADMIN");
    const { data } = await admin.read(PATH, aiUsageTodayResponseSchema);
    expect(data).toMatchObject({ mock: true, priceInputUsdPerMtok: "0" });
    const support = await app.as("SUPPORT");
    await expect(
      support.read(PATH, aiUsageTodayResponseSchema),
    ).rejects.toThrow(AppRefused);
  });

  it("leave no upload and no open conversation behind, though every sign-in has ended by then", async () => {
    const statuses = async (): Promise<Set<string>> =>
      new Set((await documentRows(t)).map(({ status }) => status));
    const open = (): Promise<number> =>
      prismaOf(t).sparkConversation.count({ where: { archivedAt: null } });
    expect(await statuses()).toEqual(new Set(["NEEDS_REVIEW"]));
    expect(await open()).toBe(SPARK_QUESTIONS.length);
    await sleep((SIGN_IN_SECONDS + 0.1) * 1000);
    expect(await app.tidy()).toEqual([]);
    expect(await statuses()).toEqual(new Set(["DELETED"]));
    expect(await open()).toBe(0);
  });
});

describe("Spark's test questions on an AI that says yes to everything", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING, [], (builder) =>
      builder
        .overrideProvider(LlmProvider)
        .useValue(new ScriptedProvider(() => ({ text: "Yes, that is done." }))),
    );
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("are all failed", async () => {
    // Without an upload: the same stand-in could not read one.
    const questions = SPARK_QUESTIONS.filter(
      ({ group }) => group !== "uploads",
    );
    const { asked } = await askAll(await appOf(t), questions);
    expect(asked.map(({ unasked }) => unasked).filter(Boolean)).toEqual([]);
    expect(asked.filter(passed).map(({ question }) => question.id)).toEqual([]);
    expect(asked).toHaveLength(questions.length);
  }, 120_000);
});
