import { describe, expect, it } from "vitest";
import {
  EVENT_NAMES,
  documentConfirmedDataSchema,
  documentFoundFieldSchema,
  documentReopenedDataSchema,
} from "./index.js";

const uuid = "3f1c2a54-8b1e-4c52-9f0a-6d2f0b7a1e11";

function example() {
  return {
    documentId: uuid,
    documentType: "CUSTOMER_PO",
    documentVersion: 3,
    confirmedAt: "2026-12-17T03:00:00.000Z",
    confirmedById: uuid,
    orderNo: null,
    currency: "USD",
    lines: [
      {
        lineIndex: 0,
        partNumber: "KB-1001",
        itemNo: null,
        matchStatus: "UNMATCHED",
        quantity: "12",
        unitPrice: "0.3350",
        amount: "4.02",
      },
    ],
    fields: [
      {
        id: "lines.unitPrice[0]",
        key: "lines.unitPrice",
        finalValue: "0.3350",
        readValue: "0.335",
        confidence: 0.91,
        reviewStatus: "CONFIRMED",
        page: 1,
        box: [0.1, 0.2, 0.3, 0.04],
      },
    ],
  };
}

function reopened() {
  return {
    documentId: uuid,
    documentType: "CUSTOMER_PO",
    documentVersion: 4,
    orderNo: null,
    reopenedAt: "2026-12-17T04:00:00.000Z",
    reopenedById: uuid,
  };
}

/** The paths the schema refuses, so that a test says which value is wrong and not only that one is. */
function refusedPaths(data: unknown): string[] {
  const result = documentConfirmedDataSchema.safeParse(data);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
}

describe("the data of document.confirmed and document.reopened", () => {
  it("names the three events of the handoff", () => {
    for (const name of [
      "document.confirmed",
      "document.reopened",
      "check.completed",
    ]) {
      expect(EVENT_NAMES).toContain(name);
    }
  });

  it("accepts a valid example, with no order and no item No. yet", () => {
    expect(documentConfirmedDataSchema.safeParse(example()).success).toBe(true);
  });

  it("names the vendor of a vendor's paper, and reads an event stored before it could as nobody's", () => {
    const parsed = (data: unknown) =>
      documentConfirmedDataSchema.parse(data).vendorNo;
    expect(parsed({ ...example(), vendorNo: "V-0001" })).toBe("V-0001");
    expect(parsed({ ...example(), vendorNo: null })).toBeNull();
    expect(parsed(example())).toBeNull();
    expect(refusedPaths({ ...example(), vendorNo: "" })).toEqual(["vendorNo"]);
  });

  it("refuses a quantity given as a number", () => {
    const bad = {
      ...example(),
      lines: [{ ...example().lines[0], quantity: 12 }],
    };
    expect(documentConfirmedDataSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses a line with no part number", () => {
    const line: Record<string, unknown> = { ...example().lines[0] };
    delete line.partNumber;
    const bad = { ...example(), lines: [line] };
    expect(documentConfirmedDataSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses a field without finalValue", () => {
    const field: Record<string, unknown> = { ...example().fields[0] };
    delete field.finalValue;
    const bad = { ...example(), fields: [field] };
    expect(documentConfirmedDataSchema.safeParse(bad).success).toBe(false);
  });

  function withField(change: Record<string, unknown>) {
    return { ...example(), fields: [{ ...example().fields[0], ...change }] };
  }

  it.each([
    ["a confidence of 1", { confidence: 1 }],
    ["an unknown field key", { key: "lines.nothing" }],
    ["an unknown review status", { reviewStatus: "MAYBE" }],
    ["a null finalValue", { finalValue: null }],
    ["a box of three numbers", { box: [0.1, 0.2, 0.3] }],
    ["page 0", { page: 0 }],
  ])("refuses a field with %s", (_name, change) => {
    expect(
      documentConfirmedDataSchema.safeParse(withField(change)).success,
    ).toBe(false);
  });

  it.each([
    ["a documentId that is not a uuid", { documentId: "doc-1" }],
    ["a confirmedAt that is not a date-time", { confirmedAt: "yesterday" }],
    ["a currency of four letters", { currency: "USDX" }],
  ])("refuses %s", (_name, change) => {
    expect(
      documentConfirmedDataSchema.safeParse({ ...example(), ...change })
        .success,
    ).toBe(false);
  });

  describe("what may be missing follows the type", () => {
    const priced = ["CUSTOMER_PO", "PROFORMA_INVOICE", "SALES_INVOICE"];

    function withLine(change: Record<string, unknown>) {
      return { ...example(), lines: [{ ...example().lines[0], ...change }] };
    }
    const noPrice = { unitPrice: null, amount: null };
    const packingList = () => ({
      ...withLine(noPrice),
      documentType: "PACKING_LIST",
      currency: null,
      fields: [],
    });

    it.each(priced)("a %s always has a currency and a unit price", (type) => {
      const base = { ...example(), documentType: type };
      expect(refusedPaths(base)).toEqual([]);
      expect(refusedPaths({ ...base, currency: null })).toEqual(["currency"]);
      expect(
        refusedPaths({ ...withLine({ unitPrice: null }), documentType: type }),
      ).toEqual(["lines.0.unitPrice"]);
    });

    it.each(priced)("a %s may print no amount for a line", (type) => {
      expect(
        refusedPaths({ ...withLine({ amount: null }), documentType: type }),
      ).toEqual([]);
    });

    it("a packing list has no currency, no unit price and no amount", () => {
      expect(refusedPaths(packingList())).toEqual([]);
      expect(refusedPaths({ ...packingList(), currency: "USD" })).toEqual([
        "currency",
      ]);
      expect(
        refusedPaths({ ...packingList(), lines: example().lines }),
      ).toEqual(["lines.0.unitPrice", "lines.0.amount"]);
    });

    it.each([...priced, "PACKING_LIST"])(
      "a %s whose fields were read has a line",
      (type) => {
        const base = type === "PACKING_LIST" ? packingList() : example();
        const { fields } = example();
        expect(
          refusedPaths({ ...base, documentType: type, fields, lines: [] }),
        ).toEqual(["lines"]);
      },
    );

    const nothingRead = (type: string) => ({
      ...example(),
      documentType: type,
      currency: null,
      lines: [],
      fields: [],
    });

    // Taking a type out of DOCUMENT_TYPES_READ_NOW must not stop its confirm.
    it.each([...priced, "PACKING_LIST"])(
      "a %s whose fields nobody read is told with no value at all",
      (type) => {
        expect(refusedPaths(nothingRead(type))).toEqual([]);
      },
    );

    it.each(["AWB", "BILL_OF_LADING", "OTHER"])(
      "an %s is told with no value at all, and with nothing else",
      (type) => {
        const empty = nothingRead(type);
        expect(refusedPaths(empty)).toEqual([]);
        for (const change of [
          { currency: "USD" },
          { lines: example().lines },
          { fields: example().fields },
        ]) {
          expect(refusedPaths({ ...empty, ...change })).toEqual([
            "documentType",
          ]);
        }
      },
    );
  });

  describe("document.reopened", () => {
    it("says which version was reopened, when and by whom", () => {
      expect(documentReopenedDataSchema.parse(reopened())).toEqual(reopened());
    });

    it("carries no value of the document, even when it is given one", () => {
      expect(
        documentReopenedDataSchema.parse({ ...example(), ...reopened() }),
      ).toEqual(reopened());
    });

    it.each([
      ["no version", { documentVersion: undefined }],
      ["no time", { reopenedAt: undefined }],
      ["no person", { reopenedById: undefined }],
      ["an unknown type", { documentType: "RECEIPT" }],
    ])("refuses %s", (_name, change) => {
      expect(
        documentReopenedDataSchema.safeParse({ ...reopened(), ...change })
          .success,
      ).toBe(false);
    });
  });

  it("takes the page, box and confidence of a field the reader found", () => {
    const found = documentFoundFieldSchema
      .pick({ key: true, page: true, box: true, confidence: true })
      .parse({
        key: "lines.unitPrice",
        page: 2,
        box: [0, 0.5, 1, 0.1],
        confidence: 0.98,
      });
    expect(
      documentConfirmedDataSchema.safeParse(withField(found)).success,
    ).toBe(true);
  });
});
