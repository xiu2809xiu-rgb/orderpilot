import { describe, expect, it } from "vitest";
import {
  DOCUMENT_BLOCKING_WARNINGS,
  DOCUMENT_EXTRACTION_WARNINGS,
  DOCUMENT_NON_BLOCKING_WARNINGS,
  ORDER_FROM_DOCUMENT_REFUSALS,
  ORDER_SEED_BLOCKING_PROBLEMS,
  ORDER_SEED_LINE_PROBLEMS,
  ORDER_SEED_PROBLEMS,
  orderFromDocumentPath,
  orderSeedResponseSchema,
  orderSourceDocumentPath,
  orderSourceDocumentSchema,
  orderSourceResponseSchema,
  seedMatchSchema,
} from "./index.js";

const ID = "0197e0a0-0000-7000-8000-000000000001";

const match = {
  printedNo: null,
  printedName: "Vellamar Network Stores",
  matchedNo: null,
  matchedName: null,
  matchedOn: null,
  possibleMatches: [
    { no: "C-0036", name: "Vellamar Network Stores", basis: "name" },
  ],
};

describe("the non-blocking warnings", () => {
  it("are every extraction warning that does not block Confirm", () => {
    expect(DOCUMENT_NON_BLOCKING_WARNINGS).toEqual(
      DOCUMENT_EXTRACTION_WARNINGS.filter(
        (w) => !(DOCUMENT_BLOCKING_WARNINGS as readonly string[]).includes(w),
      ),
    );
    expect(DOCUMENT_NON_BLOCKING_WARNINGS).not.toContain("not_a_po");
    expect(DOCUMENT_NON_BLOCKING_WARNINGS).toContain("lines_do_not_add_up");
  });
});

describe("the problem lists", () => {
  it("block on exactly the five document problems", () => {
    expect([...ORDER_SEED_BLOCKING_PROBLEMS].sort()).toEqual([
      "currency_not_usd",
      "no_lines",
      "po_number_missing",
      "po_number_too_long",
      "too_many_lines",
    ]);
    for (const p of ORDER_SEED_BLOCKING_PROBLEMS) {
      expect(ORDER_SEED_PROBLEMS).toContain(p);
    }
    expect(ORDER_SEED_BLOCKING_PROBLEMS).not.toContain("dates_out_of_order");
    expect(ORDER_SEED_BLOCKING_PROBLEMS).not.toContain("po_date_missing");
  });

  it("name the six line problems and the eight refusals", () => {
    expect(ORDER_SEED_LINE_PROBLEMS).toHaveLength(6);
    expect(ORDER_FROM_DOCUMENT_REFUSALS).toHaveLength(8);
    expect(new Set(ORDER_FROM_DOCUMENT_REFUSALS).size).toBe(8);
  });
});

describe("seedMatchSchema", () => {
  it("allows an empty printed side and a basis on each possible match", () => {
    expect(seedMatchSchema.safeParse(match).success).toBe(true);
    expect(
      seedMatchSchema.safeParse({
        ...match,
        possibleMatches: [{ no: "C-1", name: "x" }],
      }).success,
    ).toBe(false);
    expect(
      seedMatchSchema.safeParse({ ...match, matchedOn: "name" }).success,
    ).toBe(false);
  });
});

describe("orderSeedResponseSchema", () => {
  it("parses a seed", () => {
    const seed = {
      document: {
        id: ID,
        version: 4,
        fileName: "po.pdf",
        confirmedAt: "2026-12-24T01:00:00.000Z",
        confirmedByName: null,
        warnings: ["lines_do_not_add_up"],
      },
      externalDocumentNo: "PO-IN-4807",
      orderDate: "2026-12-01",
      shipmentDate: null,
      currencyCode: "USD",
      customer: match,
      lines: [
        {
          lineIndex: 0,
          partNumber: "ABC-1",
          description: null,
          quantity: "5",
          unitPrice: null,
          printedQuantity: "5",
          printedUnitPrice: "46.1720",
          item: { ...match, possibleMatches: [] },
          problems: ["price_more_decimals"],
        },
      ],
      problems: ["dates_out_of_order"],
      blocked: false,
    };
    expect(orderSeedResponseSchema.safeParse({ data: seed }).success).toBe(
      true,
    );
    const blockingAsWarning = {
      ...seed,
      document: { ...seed.document, warnings: ["not_a_po"] },
    };
    expect(
      orderSeedResponseSchema.safeParse({ data: blockingAsWarning }).success,
    ).toBe(false);
  });
});

describe("orderSourceDocumentSchema", () => {
  it("takes unique non-blocking warnings and a version of 1 or more", () => {
    expect(
      orderSourceDocumentSchema.safeParse({
        id: ID,
        version: 1,
        warningsChecked: [],
      }).success,
    ).toBe(true);
    expect(
      orderSourceDocumentSchema.safeParse({
        id: ID,
        version: 0,
        warningsChecked: [],
      }).success,
    ).toBe(false);
    expect(
      orderSourceDocumentSchema.safeParse({
        id: ID,
        version: 1,
        warningsChecked: ["other", "other"],
      }).success,
    ).toBe(false);
    expect(
      orderSourceDocumentSchema.safeParse({
        id: ID,
        version: 1,
        warningsChecked: ["not_a_po"],
      }).success,
    ).toBe(false);
  });
});

describe("the source read", () => {
  it("is null for an order typed in, and shows no id to a stranger", () => {
    expect(orderSourceResponseSchema.safeParse({ data: null }).success).toBe(
      true,
    );
    expect(
      orderSourceResponseSchema.safeParse({
        data: {
          mine: false,
          documentId: null,
          fileName: null,
          confirmedAt: "2026-12-24T01:00:00.000Z",
          confirmedByYou: false,
        },
      }).success,
    ).toBe(true);
  });
});

describe("the paths", () => {
  it("build the two routes", () => {
    expect(orderFromDocumentPath("abc")).toBe(
      "/api/v1/orders/from-document/abc",
    );
    expect(orderSourceDocumentPath("SO-1")).toBe(
      "/api/v1/orders/SO-1/source-document",
    );
  });
});
