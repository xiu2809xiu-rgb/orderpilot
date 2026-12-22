import type { DocumentFieldReason, DocumentFieldKey } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DocumentConfirmation } from "./document-confirmation.js";
import type { ReviewField } from "./field-review.js";

const confirmation = new DocumentConfirmation();

function field(
  key: DocumentFieldKey,
  line: number | null,
  over: Partial<ReviewField> = {},
): ReviewField {
  return {
    id: line === null ? key : `${key}[${String(line)}]`,
    key,
    lineIndex: line,
    required: false,
    value: "x",
    printed: "x",
    uncertain: false,
    reasons: [],
    reviewStatus: "PENDING",
    finalValue: null,
    reviewedById: null,
    reviewedAt: null,
    fieldVersion: 1,
    ...over,
  };
}
const decided = {
  reviewStatus: "CONFIRMED" as const,
  finalValue: "x",
  reviewedById: "u1",
};
const reasons = (...r: DocumentFieldReason[]) => r;

describe("DocumentConfirmation", () => {
  it("lists every field that needs a person and is undecided, by id only", () => {
    const answer = confirmation.check(
      [
        field("poNumber", null, { required: true }),
        field("customerName", null, { required: true, ...decided }),
        field("incoterms", null, { uncertain: true }),
        field("paymentTerms", null, { reasons: reasons("hidden_text") }),
        field("billTo", null, { reasons: reasons("instruction_text") }),
        field("shipTo", null, { value: null }),
        field("buyerContact", null),
        field("lines.partNumber", 0, { required: true }),
      ],
      [],
      [],
    );
    expect(answer).toEqual({
      ok: false,
      code: "fields_left",
      ids: [
        "poNumber",
        "incoterms",
        "paymentTerms",
        "billTo",
        "shipTo",
        "lines.partNumber[0]",
      ],
    });
  });

  it("is ready when what needs a person is decided, and confirms the clear rest as read", () => {
    const answer = confirmation.check(
      [
        field("poNumber", null, { required: true, ...decided }),
        field("buyerContact", null),
        field("incoterms", null, { ...decided, reviewStatus: "CORRECTED" }),
        field("lines.partNumber", 0, { required: true, ...decided }),
        field("lines.description", 0),
      ],
      [],
      [],
    );
    expect(answer).toEqual({
      ok: true,
      asRead: ["buyerContact", "lines.description[0]"],
    });
  });

  it("leaves a clear, optional, read amount due and balance for a person (S20, the server's half)", () => {
    const answer = confirmation.check(
      [
        field("piNumber", null, { required: true, ...decided }),
        field("amountDue", null),
        field("balanceDue", null),
        field("validUntil", null),
        field("lines.partNumber", 0, { required: true, ...decided }),
      ],
      [],
      [],
    );
    expect(answer).toEqual({
      ok: false,
      code: "fields_left",
      ids: ["amountDue", "balanceDue"],
    });
    const decidedAnswer = confirmation.check(
      [
        field("amountDue", null, decided),
        field("balanceDue", null, decided),
        field("validUntil", null),
        field("lines.partNumber", 0, { required: true, ...decided }),
      ],
      [],
      [],
    );
    expect(decidedAnswer).toEqual({ ok: true, asRead: ["validUntil"] });
  });

  it("leaves a dropped line out: its undecided required fields do not block, and are not confirmed", () => {
    const fields = [
      field("poNumber", null, { required: true, ...decided }),
      field("lines.partNumber", 0, { required: true, ...decided }),
      field("lines.partNumber", 1, { required: true, uncertain: true }),
      field("lines.description", 1),
    ];
    expect(confirmation.check(fields, [], [])).toMatchObject({
      ok: false,
      code: "fields_left",
    });
    expect(confirmation.check(fields, [1], [])).toEqual({
      ok: true,
      asRead: [],
    });
  });

  it("refuses a document with no line left, with the word lines as the only path", () => {
    const fields = [
      field("poNumber", null, { required: true, ...decided }),
      field("lines.partNumber", 0, { required: true, uncertain: true }),
    ];
    expect(confirmation.check(fields, [0], [])).toEqual({
      ok: false,
      code: "fields_left",
      ids: ["lines"],
    });
  });

  it.each(["not_a_po", "more_than_one_currency"] as const)(
    "refuses a document with the warning %s, whatever was decided",
    (warning) => {
      expect(
        confirmation.check(
          [
            field("poNumber", null, { required: true, ...decided }),
            field("lines.partNumber", 0, decided),
          ],
          [],
          [warning],
        ),
      ).toEqual({ ok: false, code: "warning_blocks_confirm" });
    },
  );

  it.each([
    "lines_continue_on_another_page",
    "other",
    "instruction_like_text",
    "lines_do_not_add_up",
  ] as const)("shows the warning %s and does not block", (warning) => {
    expect(
      confirmation.check(
        [
          field("poNumber", null, { required: true, ...decided }),
          field("lines.partNumber", 0, decided),
        ],
        [],
        [warning],
      ),
    ).toMatchObject({ ok: true });
  });
});

describe("DocumentConfirmation and the type (A-1, ADR 0095; A-2, ADR 0096)", () => {
  /** The types read now are the PO and the packing list, as the unit half of S5 holds. */
  const now = new DocumentConfirmation(undefined, [
    "CUSTOMER_PO",
    "PACKING_LIST",
  ]);

  it("keeps today's rules for a document with no type row", () => {
    expect(now.typeCheck(null, null)).toEqual({
      ok: true,
      checksFields: true,
    });
    expect(now.typeCheck(null, "CUSTOMER_PO")).toEqual({
      ok: true,
      checksFields: true,
    });
  });

  it("leaves an undecided type to the person: type_left (S9)", () => {
    expect(now.typeCheck({ decidedType: null }, null)).toEqual({
      ok: false,
      code: "type_left",
    });
    expect(now.typeCheck({ decidedType: null }, "CUSTOMER_PO")).toEqual({
      ok: false,
      code: "type_left",
    });
  });

  it("applies the field rules to a decided type read now whose fields were read as it", () => {
    expect(
      now.typeCheck({ decidedType: "CUSTOMER_PO" }, "CUSTOMER_PO"),
    ).toEqual({ ok: true, checksFields: true });
    expect(
      now.typeCheck({ decidedType: "PACKING_LIST" }, "PACKING_LIST"),
    ).toEqual({ ok: true, checksFields: true });
  });

  it("applies no field rule to a decided type no reader reads yet, with or without fields", () => {
    for (const type of [
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "AWB",
      "BILL_OF_LADING",
      "OTHER",
    ] as const) {
      for (const readAs of [null, "CUSTOMER_PO"] as const) {
        expect(now.typeCheck({ decidedType: type }, readAs)).toEqual({
          ok: true,
          checksFields: false,
        });
      }
    }
  });

  it("refuses a decided type read now whose fields were not read as it, or are not stored: not_read_as_type (S5)", () => {
    for (const [decidedType, readAs] of [
      ["CUSTOMER_PO", null],
      ["CUSTOMER_PO", "PACKING_LIST"],
      ["PACKING_LIST", null],
      ["PACKING_LIST", "CUSTOMER_PO"],
    ] as const) {
      expect(
        now.typeCheck({ decidedType }, readAs),
        `${decidedType} ${String(readAs)}`,
      ).toEqual({
        ok: false,
        code: "not_read_as_type",
      });
    }
  });

  it("holds every readable type to its own fields once all are read now", () => {
    const all = new DocumentConfirmation(undefined, [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ]);
    expect(all.typeCheck({ decidedType: "PROFORMA_INVOICE" }, null)).toEqual({
      ok: false,
      code: "not_read_as_type",
    });
    expect(all.typeCheck({ decidedType: "OTHER" }, null)).toEqual({
      ok: true,
      checksFields: false,
    });
  });

  it("still blocks a decided customer PO whose reader said it is not a PO, and one with two currencies (S10)", () => {
    const fields = [
      field("poNumber", null, { ...decided }),
      field("quantity" as DocumentFieldKey, 0, { ...decided }),
    ];
    for (const warning of ["not_a_po", "more_than_one_currency"] as const) {
      expect(
        confirmation.typeCheck({ decidedType: "CUSTOMER_PO" }, "CUSTOMER_PO")
          .ok,
      ).toBe(true);
      expect(confirmation.check(fields, [], [warning])).toEqual({
        ok: false,
        code: "warning_blocks_confirm",
      });
    }
  });
});
