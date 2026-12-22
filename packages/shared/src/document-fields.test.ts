import { describe, expect, it } from "vitest";
import {
  CLASSIFIED_DOCUMENT_TYPES,
  DOCUMENT_TYPES_READ_NOW,
  READABLE_DOCUMENT_TYPES,
  isReadable,
  readableDocumentTypeSchema,
} from "./document-classification.js";
import {
  DOCUMENT_EVIDENCE_OUTCOMES,
  DOCUMENT_EXTRACTION_WARNINGS,
  DOCUMENT_FIELD_CERTAINTIES,
  DOCUMENT_FIELD_GROUPS,
  DOCUMENT_FIELD_KEYS,
  DOCUMENT_FIELD_KINDS,
  DOCUMENT_FIELD_REASONS,
  DOCUMENT_FIELD_SETS,
  DOCUMENT_EXTRACTION_LIMITS,
  DOCUMENT_KEYS_A_PERSON_DECIDES,
  DOCUMENT_VALUE_KINDS,
  documentFieldKeySchema,
  PO_DOCUMENT_FIELD_KEYS,
  PO_DOCUMENT_FIELD_KINDS,
  PO_DOCUMENT_HEADER_KEYS,
  PO_DOCUMENT_LINE_KEYS,
  PO_DOCUMENT_MODEL_WARNINGS,
  PO_DOCUMENT_REQUIRED_KEYS,
  PO_DOCUMENT_TOTAL_KEYS,
  documentFieldId,
  documentFieldsPath,
  documentFieldsSchema,
  documentFoundFieldSchema,
  poDocumentFieldKeySchema,
} from "./document-fields.js";

const lists: readonly (readonly string[])[] = [
  PO_DOCUMENT_HEADER_KEYS,
  PO_DOCUMENT_LINE_KEYS,
  PO_DOCUMENT_TOTAL_KEYS,
  PO_DOCUMENT_FIELD_KEYS,
  DOCUMENT_FIELD_GROUPS,
  DOCUMENT_VALUE_KINDS,
  DOCUMENT_FIELD_CERTAINTIES,
  DOCUMENT_EVIDENCE_OUTCOMES,
  DOCUMENT_FIELD_REASONS,
  PO_DOCUMENT_MODEL_WARNINGS,
  DOCUMENT_EXTRACTION_WARNINGS,
];

describe("the fields of a customer PO", () => {
  it("has no duplicate in any list", () => {
    for (const list of lists) expect(new Set(list).size).toBe(list.length);
    expect(DOCUMENT_FIELD_REASONS).toHaveLength(32);
    expect(PO_DOCUMENT_FIELD_KEYS).toEqual([
      ...PO_DOCUMENT_HEADER_KEYS,
      ...PO_DOCUMENT_LINE_KEYS.map((key) => `lines.${key}`),
      ...PO_DOCUMENT_TOTAL_KEYS,
    ]);
  });

  it("starts the extraction warnings with the model's own", () => {
    expect(
      DOCUMENT_EXTRACTION_WARNINGS.slice(0, PO_DOCUMENT_MODEL_WARNINGS.length),
    ).toEqual(PO_DOCUMENT_MODEL_WARNINGS);
    expect(DOCUMENT_EXTRACTION_WARNINGS.slice(-2)).toEqual([
      "instruction_like_text",
      "lines_do_not_add_up",
    ]);
  });

  it("gives every key a kind, and requires only keys of the list", () => {
    const kinds = PO_DOCUMENT_FIELD_KEYS.map((key) => [
      key,
      PO_DOCUMENT_FIELD_KINDS[key],
    ]);
    expect(kinds.every(([, kind]) => kind !== undefined)).toBe(true);
    expect(
      kinds.filter(([, kind]) => kind !== "text").map(([key]) => key),
    ).toEqual([
      "poDate",
      "requiredDate",
      "currency",
      "billTo",
      "shipTo",
      "lines.quantity",
      "lines.unitPrice",
      "lines.amount",
      "subtotal",
      "tax",
      "freight",
      "total",
    ]);
    expect(PO_DOCUMENT_FIELD_KINDS["lines.quantity"]).toBe("quantity");
    expect(PO_DOCUMENT_FIELD_KINDS.billTo).toBe("address");
    expect(PO_DOCUMENT_FIELD_KINDS.freight).toBe("money");
    for (const key of PO_DOCUMENT_REQUIRED_KEYS) {
      expect(poDocumentFieldKeySchema.safeParse(key).success).toBe(true);
    }
    expect(PO_DOCUMENT_REQUIRED_KEYS).toHaveLength(7);
  });

  it("makes a field id as the ground truth writes it, and refuses a line key with no index or an index on another key", () => {
    expect(documentFieldId("poNumber", null)).toBe("poNumber");
    expect(documentFieldId("lines.unitPrice", 0)).toBe("lines.unitPrice[0]");
    expect(documentFieldId("lines.partNumber", 12)).toBe(
      "lines.partNumber[12]",
    );
    expect(() => documentFieldId("lines.quantity", null)).toThrow(RangeError);
    expect(() => documentFieldId("total", 0)).toThrow(RangeError);
    expect(() => documentFieldId("lines.amount", -1)).toThrow(RangeError);
    expect(() => documentFieldId("lines.amount", 1.5)).toThrow(RangeError);
  });
});

describe("the fields route's answer", () => {
  const field = {
    id: "lines.unitPrice[0]",
    key: "lines.unitPrice",
    group: "lines",
    lineIndex: 0,
    required: true,
    value: "64.30",
    printed: "64.30",
    claimed: null,
    evidence: "exact",
    segmentIds: ["s12"],
    page: 1,
    box: [0.1, 0.2, 0.1, 0.02],
    confidence: 0.92,
    uncertain: false,
    reasons: ["format_checked"],
    review: {
      status: "PENDING",
      finalValue: null,
      reviewedAt: null,
      fieldVersion: 1,
      mustBeTyped: false,
      clearedReasons: [],
    },
  };

  it("takes a field with a box, and one that is missing, with a null page and box", () => {
    expect(documentFoundFieldSchema.safeParse(field).success).toBe(true);
    const absent = {
      ...field,
      value: null,
      printed: null,
      evidence: "not_printed",
      segmentIds: [],
      page: null,
      box: null,
      confidence: 0,
      uncertain: true,
      reasons: ["required_missing"],
    };
    expect(documentFoundFieldSchema.safeParse(absent).success).toBe(true);
  });

  it("refuses a confidence of 1, a key that is not a field of a PO and a reason that is not a known one", () => {
    expect(
      documentFoundFieldSchema.safeParse({ ...field, confidence: 1 }).success,
    ).toBe(false);
    expect(
      documentFoundFieldSchema.safeParse({ ...field, key: "lines.colour" })
        .success,
    ).toBe(false);
    expect(
      documentFoundFieldSchema.safeParse({ ...field, reasons: ["because"] })
        .success,
    ).toBe(false);
  });

  it("names the reader and the lines, and builds its path", () => {
    const answer = {
      documentId: "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c",
      status: "NEEDS_REVIEW",
      documentVersion: 3,
      confirmedAt: null,
      confirmedById: null,
      lineStates: [{ lineIndex: 0, dropped: false }],
      reader: {
        mock: true,
        model: "mock-ai",
        promptVersion: "extract-po/1",
        readAt: "2026-12-14T08:00:00.000Z",
      },
      lines: 1,
      warnings: ["lines_do_not_add_up"],
      fields: [field],
      modelRead: null,
      classification: null,
    };
    expect(documentFieldsSchema.parse(answer)).toEqual(answer);
    expect(documentFieldsPath("abc")).toBe("/api/v1/documents/abc/fields");
  });
});

describe("the field sets of the readable types (A-2)", () => {
  it("has four readable types, each a classified type, and the switched-on ones inside them", () => {
    expect(READABLE_DOCUMENT_TYPES).toEqual([
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ]);
    for (const type of READABLE_DOCUMENT_TYPES) {
      expect(CLASSIFIED_DOCUMENT_TYPES).toContain(type);
      expect(readableDocumentTypeSchema.safeParse(type).success).toBe(true);
      expect(isReadable(type)).toBe(true);
    }
    for (const type of ["AWB", "BILL_OF_LADING", "OTHER"]) {
      expect(isReadable(type)).toBe(false);
    }
    for (const type of DOCUMENT_TYPES_READ_NOW) {
      expect(READABLE_DOCUMENT_TYPES).toContain(type);
    }
  });

  it("reads the customer PO and the packing list now, and the PI and the invoice not yet (the switch of ADR 0096)", () => {
    expect([...DOCUMENT_TYPES_READ_NOW]).toEqual([
      "CUSTOMER_PO",
      "PACKING_LIST",
    ]);
  });

  it("holds 31 keys, the PO's 20 and 11 new, with a kind for each, and the enum agrees with the list", () => {
    expect(DOCUMENT_FIELD_KEYS).toHaveLength(31);
    expect(new Set(DOCUMENT_FIELD_KEYS).size).toBe(31);
    expect([...documentFieldKeySchema.options]).toEqual([
      ...DOCUMENT_FIELD_KEYS,
    ]);
    expect(Object.keys(DOCUMENT_FIELD_KINDS).sort()).toEqual(
      [...DOCUMENT_FIELD_KEYS].sort(),
    );
    for (const key of PO_DOCUMENT_FIELD_KEYS) {
      expect(DOCUMENT_FIELD_KINDS[key]).toBe(PO_DOCUMENT_FIELD_KINDS[key]);
    }
  });

  it("gives each set its own keys, with no duplicate, and its required keys among them", () => {
    for (const type of READABLE_DOCUMENT_TYPES) {
      const set = DOCUMENT_FIELD_SETS[type];
      expect(new Set(set.keys).size).toBe(set.keys.length);
      for (const key of set.keys) {
        expect(DOCUMENT_FIELD_KEYS).toContain(key);
      }
      for (const key of [...set.requiredKeys, ...set.neededLineKeys]) {
        expect(set.keys).toContain(key);
      }
      for (const warning of set.modelWarnings) {
        expect(DOCUMENT_EXTRACTION_WARNINGS).toContain(warning);
      }
    }
  });

  it("makes the PO's entry today's lists, with the PO's 40 lines, and the others as designed", () => {
    const po = DOCUMENT_FIELD_SETS.CUSTOMER_PO;
    expect(po.keys).toEqual([...PO_DOCUMENT_FIELD_KEYS]);
    expect(po.requiredKeys).toEqual([...PO_DOCUMENT_REQUIRED_KEYS]);
    expect(po.modelWarnings).toEqual([...PO_DOCUMENT_MODEL_WARNINGS]);
    expect(po.maxLines).toBe(DOCUMENT_EXTRACTION_LIMITS.maxLines);
    expect(DOCUMENT_FIELD_SETS.PROFORMA_INVOICE.maxLines).toBe(30);
    expect(DOCUMENT_FIELD_SETS.SALES_INVOICE.maxLines).toBe(30);
    expect(DOCUMENT_FIELD_SETS.PACKING_LIST.maxLines).toBe(40);
    expect(DOCUMENT_FIELD_SETS.PACKING_LIST.keys).toEqual([
      "packingListNumber",
      "packingListDate",
      "poNumber",
      "customerName",
      "shipTo",
      "lines.partNumber",
      "lines.description",
      "lines.quantity",
      "totalQuantity",
    ]);
    expect(DOCUMENT_FIELD_SETS.PACKING_LIST.keys).not.toContain(
      "lines.unitPrice",
    );
    expect(DOCUMENT_FIELD_SETS.PROFORMA_INVOICE.requiredKeys).toHaveLength(8);
    expect(DOCUMENT_FIELD_SETS.SALES_INVOICE.requiredKeys).toHaveLength(8);
    expect(DOCUMENT_FIELD_SETS.PACKING_LIST.requiredKeys).toHaveLength(4);
    expect(DOCUMENT_FIELD_SETS.PACKING_LIST.neededLineKeys).toEqual([
      "lines.partNumber",
      "lines.quantity",
    ]);
  });

  it("names a PI's due amounts as the money a person decides, and not required", () => {
    expect([...DOCUMENT_KEYS_A_PERSON_DECIDES]).toEqual([
      "amountDue",
      "balanceDue",
    ]);
    const pi = DOCUMENT_FIELD_SETS.PROFORMA_INVOICE;
    for (const key of DOCUMENT_KEYS_A_PERSON_DECIDES) {
      expect(pi.keys).toContain(key);
      expect(pi.requiredKeys).not.toContain(key);
    }
  });

  it("takes a found field with a key of another set, and refuses a key of none", () => {
    const base = {
      id: "amountDue",
      key: "amountDue",
      group: "totals",
      lineIndex: null,
      required: false,
      value: "3000.00",
      printed: "3,000.00",
      claimed: null,
      evidence: "exact",
      segmentIds: ["s31"],
      page: 1,
      box: [0.5, 0.8, 0.2, 0.02],
      confidence: 0.95,
      uncertain: false,
      reasons: ["total_adds_up"],
      review: {
        status: "PENDING",
        finalValue: null,
        reviewedAt: null,
        fieldVersion: 1,
        mustBeTyped: false,
        clearedReasons: [],
      },
    };
    expect(documentFoundFieldSchema.safeParse(base).success).toBe(true);
    expect(
      documentFoundFieldSchema.safeParse({ ...base, key: "bankAccountNo" })
        .success,
    ).toBe(false);
  });

  it("makes a field id for a key of any set", () => {
    expect(documentFieldId("totalQuantity", null)).toBe("totalQuantity");
    expect(documentFieldId("piNumber", null)).toBe("piNumber");
    expect(() => documentFieldId("totalQuantity", 0)).toThrow(RangeError);
  });

  it("puts the two new reasons after their sums, and a line key into a field id", () => {
    const at = (reason: string) =>
      DOCUMENT_FIELD_REASONS.indexOf(
        reason as (typeof DOCUMENT_FIELD_REASONS)[number],
      );
    expect(at("due_does_not_add_up")).toBe(at("total_does_not_add_up") + 1);
    expect(at("due_not_checked")).toBe(at("total_not_checked") + 1);
    expect(documentFieldId("lines.quantity", 2)).toBe("lines.quantity[2]");
  });
});
