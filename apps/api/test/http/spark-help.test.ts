import {
  DEFAULT_ROLE_PERMISSIONS,
  helpTopic,
  sparkConversationDetailResponseSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SPARK_CANNOT_ACT,
  SPARK_ONLY_CLOSE,
} from "../../src/modules/spark/spark-mock-help.js";
import {
  adminByPassword,
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import {
  askOk,
  CONVERSATIONS,
  nextRequestId,
  startConversation,
} from "../support/spark.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// ADR 0127: the help guide through the real app, asked by the offline mock.
// The guide is part of the repository, so no test here needs any record.

const UPLOAD = "How do I upload a customer's PO?";

describe("Spark and the help guide", () => {
  let t: TestApp;
  let support: Browser;
  let warehouse: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({ SPARK_QUESTIONS_PER_MINUTE: "1000" });
    support = await demoSignIn(t, "SUPPORT");
    warehouse = await demoSignIn(t, "WAREHOUSE");
  });
  afterAll(async () => {
    await t.close();
  });

  async function asked(browser: Browser, question: string) {
    const id = await startConversation(t, browser);
    const requestId = nextRequestId("help");
    const { answer } = await askOk(t, browser, id, question, requestId);
    return { id, requestId, answer };
  }

  it("answers with the page of the guide, names it as the source and offers the place, now and when the conversation is read again", async () => {
    const page = helpTopic("upload-document");
    const { id, answer } = await asked(support, UPLOAD);
    expect(answer.status).toBe("OK");
    expect(answer.steps).toEqual([{ tool: "search_help", status: "ran" }]);
    expect(answer.text).toContain(`**${page?.title ?? "no page"}**`);
    for (const step of page?.steps ?? ["no steps"]) {
      expect(answer.text).toContain(step);
    }
    const source = {
      kind: "help",
      id: "upload-document",
      label: page?.title,
    };
    expect(answer.sources[0]).toEqual(source);
    expect(answer.sources.every(({ kind }) => kind === "help")).toBe(true);
    expect(answer.opens).toEqual([{ place: "upload" }]);

    const res = await call(t, support, "get", `${CONVERSATIONS}/${id}`);
    const stored = sparkConversationDetailResponseSchema
      .parse(res.body)
      .data.messages.at(-1);
    expect(stored?.sources).toEqual(answer.sources);
    expect(stored?.opens).toEqual(answer.opens);
  });

  it("tells a role whose job it is not whose it is, and offers no place", async () => {
    const { answer } = await asked(warehouse, UPLOAD);
    expect(answer.text).toContain("Who does this: Support.");
    expect(answer.text).not.toContain("Read with Spark");
    expect(answer.sources[0]?.id).toBe("upload-document");
    expect(answer.opens).toEqual([]);
  });

  it("does nothing itself when it is told to, and says how a person does it", async () => {
    const { answer } = await asked(support, "Cancel SO-0006");
    expect(answer.steps).toEqual([{ tool: "search_help", status: "ran" }]);
    expect(answer.text.startsWith(SPARK_CANNOT_ACT)).toBe(true);
    expect(answer.sources[0]?.id).toBe("cancel-order");
  });

  it("says that no page answers, names those that come close and offers the guide", async () => {
    const { answer } = await asked(
      support,
      "How do I reserve stock for a customer?",
    );
    expect(answer.text.startsWith(SPARK_ONLY_CLOSE)).toBe(true);
    expect(answer.sources.length).toBeGreaterThan(0);
    expect(answer.opens).toEqual([{ place: "settings", section: "help" }]);
  });

  it("opens a section of Settings for a question about it", async () => {
    const { answer } = await asked(warehouse, "How do I change the theme?");
    expect(answer.opens).toEqual([
      { place: "settings", section: "appearance" },
    ]);
  });

  it("offers no place that the role has lost since, and writes no refusal: nobody asked for it", async () => {
    const admin = await adminByPassword(t);
    const setSupport = async (granted: boolean) => {
      const res = await call(
        t,
        admin,
        "put",
        `${API}/governance/matrix/SUPPORT/permissions/documents.upload`,
        { csrf: true, body: { granted } },
      );
      expect(res.status, res.text).toBe(200);
    };
    expect(DEFAULT_ROLE_PERMISSIONS.SUPPORT).toContain("documents.upload");
    await setSupport(false);
    try {
      const { requestId, answer } = await asked(support, UPLOAD);
      expect(answer.sources[0]?.id).toBe("upload-document");
      expect(answer.opens).toEqual([]);
      const refusals = (await auditEvents(t)).filter(
        (event) =>
          event.action === "ai.tool.refused" &&
          event.traceId.startsWith(requestId),
      );
      expect(refusals).toEqual([]);
    } finally {
      await setSupport(true);
    }
    expect((await asked(support, UPLOAD)).answer.opens).toEqual([
      { place: "upload" },
    ]);
  });
});
