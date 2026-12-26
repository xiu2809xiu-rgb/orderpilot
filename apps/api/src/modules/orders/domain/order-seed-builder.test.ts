import { ORDER_MAX_LINES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type {
  OrderSourceFacts,
  OrderSourceLine,
} from "../../documents/document-order-source.service.js";
import { countKeptMatches, OrderSeedBuilder } from "./order-seed-builder.js";
import type { PoMasterMatcher } from "./po-master-match.js";

const matcher = {
  customer: (no: string | null, name: string | null) => ({
    printedNo: no,
    printedName: name,
    matchedNo: no === "C-0001" ? "C-0001" : null,
    matchedName: no === "C-0001" ? "Synthetic Co" : null,
    matchedOn: no === "C-0001" ? ("customer_no" as const) : null,
    possibleMatches: [],
  }),
  item: (part: string | null, description: string | null) => ({
    printedNo: part,
    printedName: description,
    matchedNo: part === "PN-1" ? "I-0001" : null,
    matchedName: null,
    matchedOn: part === "PN-1" ? ("part_number" as const) : null,
    possibleMatches: [],
  }),
} as unknown as PoMasterMatcher;

function line(patch: Partial<OrderSourceLine> = {}): OrderSourceLine {
  return {
    lineIndex: 0,
    partNumber: "PN-1",
    description: "Item",
    quantity: "10",
    unitPrice: "46.17",
    amount: "461.70",
    ...patch,
  };
}

function facts(
  patch: Partial<OrderSourceFacts> = {},
  header: Partial<OrderSourceFacts["header"]> = {},
): OrderSourceFacts {
  return {
    documentId: "00000000-0000-4000-8000-0000000000d1",
    version: 3,
    status: "CONFIRMED",
    documentType: "CUSTOMER_PO",
    readAs: "CUSTOMER_PO",
    sha256: "a".repeat(64),
    fileName: "po.pdf",
    confirmedAt: new Date("2026-12-01T03:00:00.000Z"),
    confirmedById: "00000000-0000-4000-8000-0000000000a1",
    orderNo: null,
    warnings: [],
    header: {
      customerName: "Synthetic Co",
      customerNumber: "C-0001",
      poNumber: "  PO-77  ",
      poDate: "2026-12-01",
      requiredDate: "2026-12-20",
      currency: "usd",
      paymentTerms: null,
      incoterms: null,
      ...header,
    },
    lines: [line()],
    ...patch,
  };
}

const build = (f: OrderSourceFacts) =>
  new OrderSeedBuilder(matcher).build(f, "Synthetic Support");

describe("OrderSeedBuilder", () => {
  it("seeds the finals of a clean PO and blocks nothing", () => {
    const seed = build(facts());
    expect(seed).toMatchObject({
      externalDocumentNo: "PO-77",
      orderDate: "2026-12-01",
      shipmentDate: "2026-12-20",
      currencyCode: "usd",
      blocked: false,
      problems: [],
      document: { version: 3, confirmedByName: "Synthetic Support" },
    });
    expect(seed.lines[0]).toMatchObject({
      quantity: "10",
      unitPrice: "46.17",
      problems: [],
    });
    expect(seed.document.confirmedAt).toBe("2026-12-01T03:00:00.000Z");
  });

  it.each([
    ["46.1", "46.1"],
    ["46.10", "46.10"],
    ["0", "0"],
  ])("uses the price %s as it is", (price, held) => {
    expect(
      build(facts({ lines: [line({ unitPrice: price })] })).lines[0]?.unitPrice,
    ).toBe(held);
  });

  it("never rounds or shortens: a third decimal leaves the price empty", () => {
    const seed = build(facts({ lines: [line({ unitPrice: "46.172" })] }));
    expect(seed.lines[0]).toMatchObject({
      unitPrice: null,
      printedUnitPrice: "46.172",
      problems: ["price_more_decimals"],
    });
    const fourth = build(facts({ lines: [line({ unitPrice: "46.1705" })] }));
    expect(fourth.lines[0]?.problems).toEqual(["price_more_decimals"]);
  });

  it("calls any other refused price or quantity invalid", () => {
    const seed = build(
      facts({ lines: [line({ unitPrice: "-3.00", quantity: "0" })] }),
    );
    expect(seed.lines[0]).toMatchObject({
      unitPrice: null,
      quantity: null,
      problems: ["price_invalid", "quantity_invalid"],
    });
  });

  it("keeps missing figures empty with their problems", () => {
    const seed = build(
      facts({
        lines: [line({ unitPrice: null, quantity: null, partNumber: null })],
      }),
    );
    expect(seed.lines[0]?.problems).toEqual([
      "part_number_missing",
      "price_missing",
      "quantity_missing",
    ]);
  });

  it("blocks on a currency other than USD, a missing or long PO number, no lines and too many", () => {
    expect(build(facts({}, { currency: "SGD" })).problems).toContain(
      "currency_not_usd",
    );
    expect(build(facts({}, { currency: null })).blocked).toBe(true);
    expect(build(facts({}, { poNumber: " " })).problems).toContain(
      "po_number_missing",
    );
    expect(build(facts({}, { poNumber: "P".repeat(36) })).problems).toContain(
      "po_number_too_long",
    );
    expect(build(facts({ lines: [] })).problems).toContain("no_lines");
    const many = Array.from({ length: ORDER_MAX_LINES + 1 }, (_, i) =>
      line({ lineIndex: i }),
    );
    const seed = build(facts({ lines: many }));
    expect(seed.problems).toContain("too_many_lines");
    expect(seed.blocked).toBe(true);
  });

  it("does not block on dates: a required date before the PO date is left empty", () => {
    const seed = build(facts({}, { requiredDate: "2026-11-30" }));
    expect(seed.shipmentDate).toBeNull();
    expect(seed.problems).toEqual(["dates_out_of_order"]);
    expect(seed.blocked).toBe(false);
  });

  it("leaves the order date empty when the PO date is missing or not a day", () => {
    for (const poDate of [null, "31/12/2026", "2026-02-30"]) {
      const seed = build(facts({}, { poDate }));
      expect(seed.orderDate).toBeNull();
      expect(seed.problems).toEqual(["po_date_missing"]);
      expect(seed.shipmentDate).toBe("2026-12-20");
    }
  });

  it("carries the warnings and the matches", () => {
    const seed = build(facts({ warnings: ["lines_do_not_add_up"] }));
    expect(seed.document.warnings).toEqual(["lines_do_not_add_up"]);
    expect(seed.customer.matchedNo).toBe("C-0001");
    expect(seed.lines[0]?.item.matchedNo).toBe("I-0001");
  });
});

describe("countKeptMatches", () => {
  const seed = build(
    facts({
      lines: [
        line(),
        line({ lineIndex: 1 }),
        line({ lineIndex: 2, partNumber: "X" }),
      ],
    }),
  );

  it("counts a customer kept and each matched item once", () => {
    expect(
      countKeptMatches(seed, "C-0001", ["I-0001", "I-0001", "I-0009"]),
    ).toEqual({
      customerMatched: true,
      linesMatched: 2,
    });
  });

  it("does not count a line twice when it was added again, nor another customer", () => {
    expect(
      countKeptMatches(seed, "C-0002", ["I-0001", "I-0001", "I-0001"]),
    ).toEqual({ customerMatched: false, linesMatched: 2 });
  });
});
