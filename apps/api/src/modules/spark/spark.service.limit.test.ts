import { describe, expect, it } from "vitest";
import type { AuditService } from "../../audit/audit.service.js";
import { ConflictError } from "../../common/domain-error.js";
import type { AppConfig } from "../../config/app-config.js";
import type { Database } from "../../database/database.js";
import type { AiStatusService } from "../ai/ai-status.service.js";
import type { LlmGateway } from "../ai/llm-gateway.js";
import { SparkRateLimitedError } from "./domain/spark-rate-limited-error.js";
import type {
  SparkConversationRepository,
  SparkScope,
  StoredMessage,
} from "./spark-conversation.repository.js";
import type { SparkToolset } from "./spark-toolset.js";
import { SparkService, type SparkCaller } from "./spark.service.js";

// The service with the stores faked: it is the order of its checks that is
// under test (who is counted, and what counts), and the HTTP tests in
// test/http/spark-ask.test.ts hold the same rules against a database.

const NOW = new Date("2026-12-10T09:00:00.000Z");

/** A conversation store in memory: just what a question touches. */
class MemoryConversations {
  readonly messages: StoredMessage[] = [];
  /** Questions that count against the daily cap. */
  asked = 0;

  find(_scope: SparkScope, id: string) {
    return Promise.resolve({
      id,
      title: null,
      createdAt: NOW,
      updatedAt: NOW,
      messageCount: this.messages.length,
    });
  }
  countQuestions() {
    return Promise.resolve(this.asked);
  }
  last(conversationId: string) {
    const own = this.messages.filter(
      (m) => m.conversationId === conversationId,
    );
    return Promise.resolve(own.at(-1) ?? null);
  }
  before() {
    return Promise.resolve([]);
  }
  append(message: Partial<StoredMessage> & Pick<StoredMessage, "role">) {
    const stored = { createdAt: NOW, ...message } as StoredMessage;
    this.messages.push(stored);
    if (message.role === "USER") this.asked += 1;
    return Promise.resolve(stored);
  }
  touch() {
    return Promise.resolve();
  }
}

function caller(scope: SparkScope): SparkCaller {
  return {
    userId: scope.userId,
    role: "SUPPORT",
    scope,
    actor: {
      userId: scope.userId,
      role: "SUPPORT",
      displayName: "Support",
      demo: false,
      sessionId: "session",
    },
    requestId: "req",
    ip: null,
  };
}

function serviceOver(
  store: MemoryConversations,
  perMinute: number,
  now: () => Date = () => NOW,
) {
  // The model call fails at once: what is under test is what happens before it.
  const gateway = {
    streamText: () => ({
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error("no model in this test")),
      }),
    }),
  };
  return new SparkService(
    store as unknown as SparkConversationRepository,
    gateway as unknown as LlmGateway,
    { status: () => ({ provider: "mock" }) } as unknown as AiStatusService,
    { forRun: () => [] } as unknown as SparkToolset,
    { record: () => Promise.resolve({}) } as unknown as AuditService,
    {
      transaction: (work: () => Promise<unknown>) => work(),
    } as unknown as Database,
    {
      spark: { questionsPerMinute: perMinute, questionsPerDay: 100 },
      ai: { timeoutMs: 1000, maxAttempts: 1, maxToolSteps: 1 },
      dataOrigin: "synthetic",
    } as unknown as AppConfig,
    now,
  );
}

const ann: SparkScope = { userId: "ann", sessionId: null };
const bo: SparkScope = { userId: "bo", sessionId: null };

describe("the per-minute limit in the question's use case", () => {
  it("counts per person: Ann at her limit does not stop Bo", async () => {
    const service = serviceOver(new MemoryConversations(), 1);
    await service.ask(caller(ann), "c1", "One");
    await expect(service.ask(caller(ann), "c1", "Two")).rejects.toBeInstanceOf(
      SparkRateLimitedError,
    );
    await expect(service.ask(caller(bo), "c2", "One")).resolves.toBeDefined();
  });

  it("holds across two conversations of one person, and says how long to wait", async () => {
    const service = serviceOver(new MemoryConversations(), 1);
    await service.ask(caller(ann), "c1", "One");
    const error = await service
      .ask(caller(ann), "c2", "Two")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SparkRateLimitedError);
    expect((error as SparkRateLimitedError).retryAfterSeconds).toBe(60);
  });

  it("does not count a refused question, and lets the person ask again when the minute has passed", async () => {
    let at = NOW.getTime();
    const service = serviceOver(
      new MemoryConversations(),
      1,
      () => new Date(at),
    );
    await service.ask(caller(ann), "c1", "One");
    for (let i = 0; i < 3; i += 1) {
      await expect(
        service.ask(caller(ann), "c1", "Again"),
      ).rejects.toBeInstanceOf(SparkRateLimitedError);
    }
    // Only the first question is in the window, so it is the one that leaves.
    at += 61_000;
    await expect(
      service.ask(caller(ann), "c1", "Later"),
    ).resolves.toBeDefined();
  });

  it("does not count a question refused over the daily cap", async () => {
    const store = new MemoryConversations();
    const service = serviceOver(store, 1);
    store.asked = 100;
    await expect(service.ask(caller(ann), "c1", "One")).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    store.asked = 0;
    await expect(service.ask(caller(ann), "c1", "One")).resolves.toBeDefined();
  });

  it("gives the slot back when another question was still waiting (409)", async () => {
    const store = new MemoryConversations();
    store.messages.push({
      conversationId: "c1",
      seq: 1,
      role: "USER",
      createdAt: NOW,
    } as StoredMessage);
    const service = serviceOver(store, 1);
    for (let i = 0; i < 3; i += 1) {
      await expect(
        service.ask(caller(ann), "c1", "Again?"),
      ).rejects.toBeInstanceOf(ConflictError);
    }
    await expect(service.ask(caller(ann), "c2", "One")).resolves.toBeDefined();
  });
});
