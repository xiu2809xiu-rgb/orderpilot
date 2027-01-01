import { describe, expect, it } from "vitest";
import { DOCUMENT_FILTER_MAX } from "./document-cabinet.js";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from "./permissions.js";
import { ROLES } from "./roles.js";
import {
  SPARK_ERROR_CODES,
  SPARK_ORDER_TABS,
  SPARK_QUESTION_MAX_LENGTH,
  sparkAskSchema,
  sparkCreateConversationSchema,
  sparkMessageSchema,
  SPARK_PAGE_NAMES,
  SPARK_PAGES,
  SPARK_PLACE_NAMES,
  SPARK_RECORD_NAMES,
  SPARK_RECORDS,
  SPARK_SETTINGS_SECTIONS,
  sparkPlaceNeeds,
  sparkPlaceSchema,
  sparkSourceSchema,
} from "./spark.js";

describe("the spark.use permission", () => {
  it("is named, and held by every role except the System admin by default", () => {
    expect(PERMISSIONS).toContain("spark.use");
    for (const role of ROLES) {
      expect(DEFAULT_ROLE_PERMISSIONS[role].includes("spark.use"), role).toBe(
        role !== "SYSTEM_ADMIN",
      );
    }
  });
});

describe("Spark's request schemas", () => {
  it("trims a question, and refuses an empty one, a long one and another field", () => {
    expect(sparkAskSchema.parse({ question: "  Hello  " })).toEqual({
      question: "Hello",
    });
    expect(sparkAskSchema.safeParse({ question: "   " }).success).toBe(false);
    expect(
      sparkAskSchema.safeParse({
        question: "x".repeat(SPARK_QUESTION_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      sparkAskSchema.safeParse({
        question: "x".repeat(SPARK_QUESTION_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      sparkAskSchema.safeParse({ question: "Hello", role: "APPROVER" }).success,
    ).toBe(false);
  });

  it("counts a Chinese and a Hindi question in characters, up to the limit", () => {
    for (const unit of ["库", "क"]) {
      expect(
        sparkAskSchema.safeParse({
          question: unit.repeat(SPARK_QUESTION_MAX_LENGTH),
        }).success,
      ).toBe(true);
      expect(
        sparkAskSchema.safeParse({
          question: unit.repeat(SPARK_QUESTION_MAX_LENGTH + 1),
        }).success,
      ).toBe(false);
    }
  });

  it("takes an empty conversation or a short title, and nothing else", () => {
    expect(sparkCreateConversationSchema.safeParse({}).success).toBe(true);
    expect(
      sparkCreateConversationSchema.safeParse({ title: "Late orders" }).success,
    ).toBe(true);
    expect(
      sparkCreateConversationSchema.safeParse({ title: "x".repeat(121) })
        .success,
    ).toBe(false);
    expect(
      sparkCreateConversationSchema.safeParse({ userId: "x" }).success,
    ).toBe(false);
  });
});

describe("a Spark message", () => {
  const message = {
    id: "0192f3c4-7b1e-7c3a-9d2f-5a6b7c8d9e0f",
    conversationId: "0192f3c4-7b1e-7c3a-9d2f-5a6b7c8d9e10",
    seq: 2,
    role: "ASSISTANT",
    status: "FAILED",
    text: "",
    sources: [],
    opens: [],
    steps: [],
    provider: null,
    errorCode: "refused",
    createdAt: "2026-11-22T09:00:00.000Z",
  };

  it("carries a failed answer as a code and no text", () => {
    expect(sparkMessageSchema.parse(message)).toEqual(message);
  });

  it("refuses an error code that is not on the short list, so a message or a rule cannot travel as one", () => {
    expect(SPARK_ERROR_CODES).toContain("refused");
    expect(
      sparkMessageSchema.safeParse({ ...message, errorCode: "real-data-rule" })
        .success,
    ).toBe(false);
  });
});

describe("a paper that a search found, as a source of an answer", () => {
  const found = {
    name: "scan_0032.pdf",
    type: "PACKING_LIST",
    documentNo: "PK-5512",
    poNo: "4500123",
    company: null,
    foundParts: ["HX-MK-750B"],
    search: "HX-MK-750B",
    close: false,
    readByAi: true,
  };
  const document = {
    kind: "document",
    id: "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c",
    label: "Document scan_0032.pdf",
  };

  it("holds what is filed about it, and a source without it still reads", () => {
    expect(sparkSourceSchema.parse({ ...document, found }).found).toEqual(
      found,
    );
    expect(sparkSourceSchema.parse(document)).toEqual(document);
  });

  it("holds the number it was found by, and the whole search when there were several", () => {
    const more = {
      ...found,
      customerNo: "C-0036",
      orderNo: "SO-20261202-0001",
      searchedBy: {
        search: "PK-5512",
        type: "PACKING_LIST",
        state: "needs_review",
        documentDateFrom: "2026-12-01",
        documentDateTo: "2026-12-31",
      },
    };
    expect(sparkSourceSchema.parse({ ...document, found: more }).found).toEqual(
      more,
    );
    // No filter at all is a search as well: the newest uploads.
    const newest = { ...found, searchedBy: {} };
    expect(
      sparkSourceSchema.parse({ ...document, found: newest }).found,
    ).toEqual(newest);
  });

  it("is a document and nothing else", () => {
    const order = { kind: "order", id: "SO-0001", label: "Order SO-0001" };
    expect(sparkSourceSchema.safeParse(order).success).toBe(true);
    expect(
      sparkSourceSchema.safeParse({ ...order, found }).error?.issues,
    ).toMatchObject([
      { path: ["found"], message: "Only a document is found by a search." },
    ]);
  });

  it("takes the shortest and the longest of each text, and nothing beyond", () => {
    const takes = (over: object) =>
      sparkSourceSchema.safeParse({ ...document, ...over }).success;
    const filed = (over: object) => takes({ found: { ...found, ...over } });
    for (const length of [1, 200]) {
      const text = "n".repeat(length);
      expect(takes({ label: text }), String(length)).toBe(true);
      expect(filed({ name: text }), String(length)).toBe(true);
    }
    expect(takes({ id: "7", page: 1 })).toBe(true);
    expect(takes({ id: "7".repeat(64), page: 9999 })).toBe(true);
    expect(filed({ foundParts: ["7"], search: "s".repeat(100) })).toBe(true);
    for (const over of [
      { label: "" },
      { label: "n".repeat(201) },
      { id: "" },
      { id: "7".repeat(65) },
      { page: 0 },
      { page: 10_000 },
    ]) {
      expect(takes(over), Object.keys(over).join()).toBe(false);
    }
    for (const over of [
      { name: "" },
      { name: "n".repeat(201) },
      { foundParts: [""] },
      { search: "s".repeat(101) },
      { company: "c".repeat(DOCUMENT_FILTER_MAX + 1) },
      { customerNo: "" },
      { customerNo: "c".repeat(DOCUMENT_FILTER_MAX + 1) },
      { orderNo: "" },
      { orderNo: "c".repeat(DOCUMENT_FILTER_MAX + 1) },
      { searchedBy: { search: "s".repeat(101) } },
      { searchedBy: { type: "RECEIPT" } },
    ]) {
      expect(filed(over), Object.keys(over).join()).toBe(false);
    }
  });

  it("never leaves open whether it only comes close, or who stands behind it", () => {
    for (const key of ["close", "readByAi"]) {
      const unsaid = { ...found, [key]: undefined };
      expect(
        sparkSourceSchema.safeParse({ ...document, found: unsaid }).success,
        key,
      ).toBe(false);
    }
  });
});

describe("a place Spark may offer to open", () => {
  const accepts = (place: unknown) => sparkPlaceSchema.safeParse(place).success;

  it("names every page and record once, each with a permission the platform checks or none", () => {
    expect(new Set(SPARK_PLACE_NAMES).size).toBe(SPARK_PLACE_NAMES.length);
    expect(Object.keys(SPARK_PAGES)).toEqual([...SPARK_PAGE_NAMES]);
    expect(Object.keys(SPARK_RECORDS)).toEqual([...SPARK_RECORD_NAMES]);
    for (const needs of [
      ...Object.values(SPARK_PAGES),
      ...Object.values(SPARK_RECORDS),
    ]) {
      if (needs !== null) expect(PERMISSIONS).toContain(needs);
    }
  });

  it("takes a page, a record, an order's tab and a document with its page", () => {
    expect(accepts({ place: "orders" })).toBe(true);
    expect(accepts({ place: "customer", id: "C-0001" })).toBe(true);
    expect(accepts({ place: "order", id: "SO-0001", tab: "checks" })).toBe(
      true,
    );
    expect(
      accepts({
        place: "document",
        id: "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c",
        name: "po.pdf",
        page: 2,
      }),
    ).toBe(true);
  });

  it("needs the permission of its page, and for the Messages tab of an order that of the tab too", () => {
    expect(sparkPlaceNeeds({ place: "home" })).toEqual([]);
    expect(sparkPlaceNeeds({ place: "audit" })).toEqual(["audit.read"]);
    expect(sparkPlaceNeeds({ place: "order" })).toEqual(["orders.read"]);
    for (const tab of SPARK_ORDER_TABS) {
      expect(sparkPlaceNeeds({ place: "order", tab }), tab).toEqual(
        tab === "messages" ? ["orders.read", "drafts.read"] : ["orders.read"],
      );
    }
    // Only an order has tabs, so a tab beside anything else asks for nothing.
    expect(sparkPlaceNeeds({ place: "item", tab: "messages" })).toEqual([
      "orders.read",
    ]);
  });

  it("needs a permission only for the sections of Settings that are not everybody's", () => {
    expect(sparkPlaceNeeds({ place: "settings" })).toEqual([]);
    const needs = SPARK_SETTINGS_SECTIONS.flatMap((section) =>
      sparkPlaceNeeds({ place: "settings", section }).map((one) => [
        section,
        one,
      ]),
    );
    expect(needs).toEqual([
      ["health", "settings.manage"],
      ["pictures", "users.manage"],
    ]);
    // Only Settings has sections.
    expect(sparkPlaceNeeds({ place: "home", section: "health" })).toEqual([]);
  });

  it("takes a section of Settings, and of no other page", () => {
    expect(accepts({ place: "settings", section: "help" })).toBe(true);
    expect(accepts({ place: "settings", section: "secrets" })).toBe(false);
    expect(accepts({ place: "home", section: "help" })).toBe(false);
    expect(accepts({ place: "order", id: "SO-0001", section: "help" })).toBe(
      false,
    );
  });

  it("opens the Documents page, and no other, with a search and how many matched", () => {
    const find = {
      filters: { search: "PO 4500123", type: "PACKING_LIST" },
      matched: 12,
    };
    expect(sparkPlaceSchema.parse({ place: "documents", find }).find).toEqual(
      find,
    );
    expect(accepts({ place: "documents" })).toBe(true);
    expect(accepts({ place: "upload", find })).toBe(false);
    expect(accepts({ place: "order", id: "SO-0001", find })).toBe(false);
    expect(accepts({ place: "documents", find: { ...find, matched: 1 } })).toBe(
      true,
    );
    // A search that nothing matched is no place to go to.
    expect(accepts({ place: "documents", find: { ...find, matched: 0 } })).toBe(
      false,
    );
    expect(
      accepts({
        place: "documents",
        find: { ...find, filters: { state: "NEEDS_REVIEW" } },
      }),
    ).toBe(false);
  });

  it("refuses a name that is not on the list, so an address is never a place", () => {
    for (const place of ["https://example.test/", "/orders", "messages"]) {
      expect(accepts({ place }), place).toBe(false);
    }
  });

  it("refuses an id that could read as an address or a path", () => {
    for (const id of [
      "https://example.test",
      "//example.test",
      "../users",
      "SO-0001?tab=x",
      "a b",
      "",
      "x".repeat(65),
    ]) {
      expect(accepts({ place: "order", id }), id).toBe(false);
    }
  });

  it("holds the parts together: a record needs an id, a page has none, and each extra has its place", () => {
    expect(accepts({ place: "order" })).toBe(false);
    expect(accepts({ place: "orders", id: "SO-0001" })).toBe(false);
    expect(accepts({ place: "item", id: "I-0001", tab: "lines" })).toBe(false);
    expect(accepts({ place: "order", id: "SO-0001", tab: "payments" })).toBe(
      false,
    );
    expect(accepts({ place: "order", id: "SO-0001", page: 2 })).toBe(false);
    expect(accepts({ place: "order", id: "SO-0001", name: "x" })).toBe(false);
    expect(
      accepts({
        place: "document",
        id: "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c",
      }),
    ).toBe(false);
  });
});
