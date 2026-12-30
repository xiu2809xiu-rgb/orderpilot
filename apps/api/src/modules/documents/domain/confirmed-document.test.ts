import {
  documentConfirmedDataSchema,
  documentFieldId,
  type DocumentFieldKey,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { DocumentRecord } from "../document-types.js";
import {
  ConfirmedDocument,
  decidedTypeOf,
  type ConfirmedFacts,
  type DecidedValues,
} from "./confirmed-document.js";

const ID = "0198f2c8-0000-7000-8000-000000000001";
const ME = "0198f2c8-0000-7000-8000-0000000000aa";
const AT = new Date("2026-12-27T02:00:00.000Z");

type Stored = DecidedValues["fields"][number];

/** A decided field: the reader read one value, and a person made another the final one. */
const field = (
  key: DocumentFieldKey,
  finalValue: string | null,
  lineIndex: number | null = null,
): Stored =>
  ({
    id: documentFieldId(key, lineIndex),
    key,
    lineIndex,
    value: `read ${key}`,
    finalValue,
    confidence: 0.91,
    reviewStatus: "CORRECTED",
    page: 1,
    box: [0.1, 0.2, 0.3, 0.04],
    // What a stored field has besides: none of it is told.
    rawText: "RAW-TEXT",
    reviewedById: ME,
  }) as unknown as Stored;

const line = (index: number, priced = true): Stored[] => [
  field("lines.partNumber", `KB-${String(index)}`, index),
  field("lines.description", `Keyboard ${String(index)}`, index),
  field("lines.quantity", "12", index),
  ...(priced
    ? [
        field("lines.unitPrice", "0.3350", index),
        field("lines.amount", "4.02", index),
      ]
    : []),
];

const typed = (type: string | null) =>
  (type === null
    ? null
    : { decidedType: type }) as unknown as DocumentRecord["classification"];

const facts = (
  type: string | null,
  values: DecidedValues | null,
  change: Partial<ConfirmedFacts> = {},
): ConfirmedFacts => ({
  document: {
    id: ID,
    version: 5,
    confirmedAt: AT,
    confirmedById: ME,
    classification: typed(type),
  },
  orderNo: null,
  vendorNo: null,
  values,
  ...change,
});

const po = (change: Partial<DecidedValues> = {}): DecidedValues => ({
  lineCount: 1,
  droppedLines: [],
  fields: [
    field("poNumber", "PO-IN-4807"),
    field("currency", "USD"),
    ...line(0),
  ],
  ...change,
});

const told = (f: ConfirmedFacts) => {
  const data = new ConfirmedDocument().dataOf(f);
  // Every shape this class builds has to be one the consumers read.
  expect(documentConfirmedDataSchema.safeParse(data).error).toBeUndefined();
  return data;
};

describe("ConfirmedDocument", () => {
  it("tells the final values of a customer PO, and which version was confirmed, when and by whom", () => {
    const data = told(
      facts("CUSTOMER_PO", po(), { orderNo: "SO-20261227-0001" }),
    );
    expect(data).toMatchObject({
      documentId: ID,
      documentType: "CUSTOMER_PO",
      documentVersion: 5,
      confirmedAt: AT.toISOString(),
      confirmedById: ME,
      orderNo: "SO-20261227-0001",
      currency: "USD",
    });
    expect(data.lines).toEqual([
      {
        lineIndex: 0,
        partNumber: "KB-0",
        itemNo: null,
        matchStatus: "UNMATCHED",
        quantity: "12",
        unitPrice: "0.3350",
        amount: "4.02",
      },
    ]);
  });

  it("tells of each field what was read, what was decided and where it stands, and nothing else", () => {
    const data = told(facts("CUSTOMER_PO", po()));
    expect(data.fields.map((f) => f.id)).toEqual(po().fields.map((f) => f.id));
    expect(data.fields[0]).toEqual({
      id: "poNumber",
      key: "poNumber",
      finalValue: "PO-IN-4807",
      readValue: "read poNumber",
      confidence: 0.91,
      reviewStatus: "CORRECTED",
      page: 1,
      box: [0.1, 0.2, 0.3, 0.04],
    });
    expect(JSON.stringify(data)).not.toContain("RAW-TEXT");
  });

  it("leaves a dropped line out of the lines and of the fields, and keeps the others' numbers", () => {
    const values = po({
      lineCount: 3,
      droppedLines: [1],
      fields: [field("currency", "USD"), ...line(0), ...line(1), ...line(2)],
    });
    const data = told(facts("CUSTOMER_PO", values));
    expect(data.lines.map((l) => [l.lineIndex, l.partNumber])).toEqual([
      [0, "KB-0"],
      [2, "KB-2"],
    ]);
    expect(data.fields.some((f) => f.id.endsWith("[1]"))).toBe(false);
    expect(data.fields.some((f) => f.id === "lines.quantity[2]")).toBe(true);
  });

  it("does not ask for a value a dropped line never got", () => {
    const values = po({
      lineCount: 2,
      droppedLines: [1],
      fields: [
        field("currency", "USD"),
        ...line(0),
        field("lines.partNumber", null, 1),
      ],
    });
    expect(told(facts("CUSTOMER_PO", values)).lines).toHaveLength(1);
  });

  it("tells a line with no printed amount, for a PO that has none", () => {
    const values = po({
      fields: [
        field("currency", "USD"),
        ...line(0).filter((f) => f.key !== "lines.amount"),
      ],
    });
    expect(told(facts("CUSTOMER_PO", values)).lines[0]?.amount).toBeNull();
  });

  it("tells a packing list without a currency or a price", () => {
    const data = told(
      facts("PACKING_LIST", {
        lineCount: 1,
        droppedLines: [],
        fields: line(0, false),
      }),
    );
    expect(data.currency).toBeNull();
    expect(data.lines[0]).toMatchObject({
      quantity: "12",
      unitPrice: null,
      amount: null,
    });
  });

  it.each(["AWB", "BILL_OF_LADING", "OTHER"])(
    "tells that an %s is confirmed, with no value",
    (type) => {
      expect(told(facts(type, null))).toMatchObject({
        documentType: type,
        currency: null,
        lines: [],
        fields: [],
      });
    },
  );

  it.each([
    ["a kept field", po({ fields: [field("currency", null), ...line(0)] })],
    ["the part number of a kept line", po({ lineCount: 2 })],
  ])(
    "throws when %s has no final value, so that the confirm rolls back",
    (_what, values) => {
      expect(() =>
        new ConfirmedDocument().dataOf(facts("CUSTOMER_PO", values)),
      ).toThrow(RangeError);
    },
  );

  it("throws for a document that is not confirmed", () => {
    const open = facts("CUSTOMER_PO", po());
    expect(() =>
      new ConfirmedDocument().dataOf({
        ...open,
        document: { ...open.document, confirmedAt: null, confirmedById: null },
      }),
    ).toThrow(RangeError);
  });
});

describe("decidedTypeOf", () => {
  it("is the type a person decided, and a customer PO for a document older than types", () => {
    expect(decidedTypeOf({ classification: typed("SALES_INVOICE") })).toBe(
      "SALES_INVOICE",
    );
    expect(decidedTypeOf({ classification: typed(null) })).toBe("CUSTOMER_PO");
  });
});
