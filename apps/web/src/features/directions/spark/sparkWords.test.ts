import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  failureWords,
  openSourceWords,
  problemWords,
  providerWords,
  sourceLink,
  stepWords,
} from "./sparkWords";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-spark"]);
});

const t = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`directions-spark:${key}`, options ?? {});

describe("where a source opens", () => {
  it("is the app's own page for an order and an item, with the id made safe", () => {
    expect(sourceLink({ kind: "order", id: "SO-1", label: "x" })).toBe(
      "/orders/SO-1",
    );
    expect(sourceLink({ kind: "item", id: "I-0025", label: "x" })).toBe(
      "/master-data/items/I-0025",
    );
    expect(sourceLink({ kind: "order", id: "../admin?x=1", label: "x" })).toBe(
      "/orders/..%2Fadmin%3Fx%3D1",
    );
  });

  it("is the page of the help guide in Settings", () => {
    expect(
      sourceLink({ kind: "help", id: "raise-spr", label: "Raise an SPR" }),
    ).toBe("/settings?section=help&topic=raise-spr");
  });

  it.each(["exception", "kpi", "query", "document"] as const)(
    "is nothing for a %s, which has no page yet",
    (kind) => {
      expect(sourceLink({ kind, id: "x", label: "x" })).toBeNull();
    },
  );
});

describe("what a source's link says it opens", () => {
  it.each([
    [{ kind: "order", id: "SO-1", label: "Order SO-1" }, "Open order SO-1"],
    [{ kind: "item", id: "I-1", label: "Item I-1, Mouse" }, "Open item I-1"],
    [
      { kind: "help", id: "theme", label: "Change between light and dark" },
      "Open this page of the help guide",
    ],
    [
      { kind: "document", id: "x", label: "po.pdf", page: 2 },
      "Open the review page of po.pdf, page 2",
    ],
    [
      { kind: "document", id: "x", label: "po.pdf" },
      "Open the review page of po.pdf",
    ],
  ] as const)("%o: %j", (source, words) => {
    expect(openSourceWords(t, source)).toBe(words);
  });
});

describe("the words of a tool step", () => {
  it.each([
    ["check_stock", "ran", "Looked up the stock"],
    ["find_orders", "ran", "Searched the orders"],
    ["get_order", "ran", "Read the order"],
    ["check_stock", "refused", "Was not allowed to look up the stock"],
    ["get_order", "failed", "Could not read the order"],
    ["find_documents", "ran", "Listed your uploads"],
    ["get_document", "ran", "Read your upload"],
    ["get_document", "refused", "Was not allowed to read your upload"],
    ["find_documents", "failed", "Could not list your uploads"],
    ["offer_to_open", "ran", "Checked what you may open"],
    ["offer_to_open", "failed", "Could not check that place"],
    ["search_help", "ran", "Looked in the help guide"],
    ["search_help", "failed", "Could not look in the help guide"],
    ["made_up_tool", "ran", "Used a tool"],
    ["constructor", "failed", "A tool request failed"],
    ["__proto__", "refused", "A tool request was refused"],
  ] as const)("%s that %s reads %j", (tool, status, words) => {
    expect(stepWords(t, { tool, status })).toBe(words);
  });
});

describe("who answered", () => {
  it("is Mock AI for the mock, whatever its model is called", () => {
    expect(
      providerWords(t, { provider: "mock", model: "mock-llm", mock: true }),
    ).toBe("Mock AI");
  });

  it("is the model's own name for a real provider", () => {
    expect(
      providerWords(t, { provider: "gemini", model: "gemini-x", mock: false }),
    ).toBe("gemini-x");
  });

  it("is nothing when the answer has no provider", () => {
    expect(providerWords(t, null)).toBeNull();
  });
});

describe("why an answer failed", () => {
  it("reads a code this app does not know as the general failure", () => {
    expect(failureWords(t, "a-new-code")).toBe(failureWords(t, "internal"));
    expect(failureWords(t, null)).toBe(failureWords(t, "internal"));
  });
});

describe("what a failed call says", () => {
  it("names the wait for a limit when the API gave one, in the singular too", () => {
    const limited = (retryAfterSeconds: number | null) =>
      problemWords(t, { kind: "limited", traceId: null, retryAfterSeconds });
    expect(limited(1)).toContain("in 1 second.");
    expect(limited(30)).toContain("in 30 seconds.");
    expect(limited(null)).toContain("Try again later");
  });
});
