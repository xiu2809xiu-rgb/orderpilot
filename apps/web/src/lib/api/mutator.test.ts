import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "./instance";
import {
  DRAFT_SEND_TIMEOUT_MS,
  SPARK_ANSWER_TIMEOUT_MS,
  apiMutator,
  withQuery,
} from "./mutator";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("withQuery", () => {
  it("leaves a URL alone when there is nothing to add", () => {
    expect(withQuery("/api/v1/orders", undefined)).toBe("/api/v1/orders");
    expect(withQuery("/api/v1/orders", { page: undefined })).toBe(
      "/api/v1/orders",
    );
  });

  it("sends an array as repeated keys, not as JSON", () => {
    expect(
      withQuery("/api/v1/orders", { status: ["OPEN", "HELD"], page: 2 }),
    ).toBe("/api/v1/orders?status=OPEN&status=HELD&page=2");
  });

  it("encodes values", () => {
    expect(withQuery("/api/v1/orders", { search: "a&b" })).toBe(
      "/api/v1/orders?search=a%26b",
    );
  });
});

describe("apiMutator waiting", () => {
  it("gives Spark's ask a longer wait than the default, and no other route", async () => {
    const asked: { url: string; timeoutMs?: number }[] = [];
    vi.spyOn(apiClient, "request").mockImplementation((options) => {
      asked.push({ url: options.url, timeoutMs: options.timeoutMs });
      return Promise.resolve(undefined as never);
    });
    await apiMutator({
      url: "/api/v1/spark/conversations/c-1/messages",
      method: "POST",
      data: { question: "q" },
    });
    await apiMutator({
      url: "/api/v1/spark/conversations/c-1/messages",
      method: "GET",
    });
    await apiMutator({ url: "/api/v1/spark/conversations", method: "POST" });
    await apiMutator({ url: "/api/v1/orders", method: "GET" });
    expect(asked.map((call) => call.timeoutMs)).toEqual([
      SPARK_ANSWER_TIMEOUT_MS,
      undefined,
      undefined,
      undefined,
    ]);
    expect(SPARK_ANSWER_TIMEOUT_MS).toBeGreaterThan(15_000);
  });

  it("waits longer while the AI writes a draft or a message is being sent", async () => {
    const asked: (number | undefined)[] = [];
    vi.spyOn(apiClient, "request").mockImplementation((options) => {
      asked.push(options.timeoutMs);
      return Promise.resolve(undefined as never);
    });
    const post = (url: string, data?: unknown) =>
      apiMutator({ url, method: "POST", data });
    await post("/api/v1/drafts", { mode: "ai" });
    await post("/api/v1/drafts", { mode: "blank" });
    await post("/api/v1/drafts/d-1/send", { version: 1 });
    await post("/api/v1/drafts/d-1/discard", { version: 1 });
    await apiMutator({ url: "/api/v1/drafts", method: "GET" });
    expect(asked).toEqual([
      SPARK_ANSWER_TIMEOUT_MS,
      undefined,
      DRAFT_SEND_TIMEOUT_MS,
      undefined,
      undefined,
    ]);
    expect(DRAFT_SEND_TIMEOUT_MS).toBeGreaterThan(15_000);
  });
});
