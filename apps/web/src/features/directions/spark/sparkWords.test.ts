import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { foundPaper, message } from "./sparkTestKit";
import {
  announcementOf,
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
    // The chip itself says the file and the page.
    [
      { kind: "document", id: "x", label: "Document po.pdf, page 2", page: 2 },
      "Open its review page",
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
    ["find_documents", "ran", "Searched your uploads"],
    ["get_document", "ran", "Read your upload"],
    ["get_document", "refused", "Was not allowed to read your upload"],
    ["find_documents", "failed", "Could not search your uploads"],
    ["find_documents", "refused", "Was not allowed to search your uploads"],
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

describe("what is said aloud of the papers under an answer", () => {
  const near = (id: string) => foundPaper(id, { close: true });
  const saidOf = (...sources: readonly ReturnType<typeof foundPaper>[]) =>
    announcementOf(t, {
      id: 1,
      question: "Which papers are there?",
      phase: "answered",
      answer: message({ text: "Here they are.", sources: [...sources] }),
      problem: null,
      fresh: true,
      startedAt: 0,
      seconds: 1,
    });

  it("is how many are listed, and which of them only come close", () => {
    expect(saidOf()).toBe("Spark answered: Here they are.");
    expect(saidOf(foundPaper("a"))).toBe(
      "Spark answered: Here they are. 1 document is listed under the answer.",
    );
    expect(saidOf(foundPaper("a"), foundPaper("b"))).toBe(
      "Spark answered: Here they are. 2 documents are listed under the answer.",
    );
    expect(saidOf(near("a"))).toBe(
      "Spark answered: Here they are. 1 document that only comes close is listed under the answer.",
    );
    expect(saidOf(near("a"), foundPaper("b"), near("c"))).toBe(
      "Spark answered: Here they are. 1 document is listed under the answer. 2 documents that only come close are listed under the answer.",
    );
  });

  it("counts a paper of two lists once, and as one that fits when it fits one of the searches", () => {
    const narrow = { searchedBy: { search: "PO 4500124" }, close: true };
    const wide = { searchedBy: { type: "PACKING_LIST" } } as const;
    expect(
      saidOf(
        foundPaper("a", narrow),
        foundPaper("b", narrow),
        foundPaper("a", wide),
        foundPaper("a", { searchedBy: {} }),
      ),
    ).toBe(
      "Spark answered: Here they are. 1 document is listed under the answer. 1 document that only comes close is listed under the answer.",
    );
  });
});
