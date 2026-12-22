import type { DocumentFieldReason, DocumentFieldKey } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DecidedChecks } from "./decided-checks.js";
import type { ReviewField } from "./field-review.js";

const checks = new DecidedChecks();

function field(
  key: DocumentFieldKey,
  line: number | null,
  value: string | null,
  reasons: DocumentFieldReason[] = [],
  decided?: string,
): ReviewField {
  return {
    id: line === null ? key : `${key}[${String(line)}]`,
    key,
    lineIndex: line,
    required: false,
    value,
    printed: value,
    uncertain: reasons.length > 0,
    reasons,
    reviewStatus: decided === undefined ? "PENDING" : "CORRECTED",
    finalValue: decided ?? null,
    reviewedById: decided === undefined ? null : "u1",
    reviewedAt: null,
    fieldVersion: 1,
  };
}

/** One line, 3 x 5.00 = 15.00, printed as 16.00: the amount does not multiply, and the total of 17.00 does not match. */
const wrongAmount = (
  amountDecided?: string,
  lineTwo = false,
): ReviewField[] => [
  field("lines.quantity", 0, "3", ["line_does_not_multiply"]),
  field("lines.unitPrice", 0, "5.00", ["line_does_not_multiply"]),
  field(
    "lines.amount",
    0,
    "16.00",
    ["line_does_not_multiply", "total_does_not_add_up"],
    amountDecided,
  ),
  ...(lineTwo
    ? [
        field("lines.quantity", 1, "1"),
        field("lines.unitPrice", 1, "4.00"),
        field("lines.amount", 1, "4.00", ["line_does_not_multiply"]),
      ]
    : []),
  field("total", null, "17.00", ["total_does_not_add_up"]),
];

describe("DecidedChecks: a line that did not multiply", () => {
  it("clears nothing while the values are the ones that were read", () => {
    expect([...checks.cleared(wrongAmount(), [], "CUSTOMER_PO")]).toEqual([]);
  });

  it("clears the reason on all three numbers of the line once the decided amount multiplies", () => {
    const cleared = checks.cleared(wrongAmount("15.00"), [], "CUSTOMER_PO");
    expect(cleared.get("lines.quantity[0]")).toEqual([
      "line_does_not_multiply",
    ]);
    expect(cleared.get("lines.unitPrice[0]")).toEqual([
      "line_does_not_multiply",
    ]);
    expect(cleared.get("lines.amount[0]")).toContain("line_does_not_multiply");
  });

  it("keeps the reason when the typed value still does not multiply", () => {
    expect(
      checks
        .cleared(wrongAmount("15.01"), [], "CUSTOMER_PO")
        .has("lines.quantity[0]"),
    ).toBe(false);
  });

  it("clears the total's reason and the amounts' when the decided amount and total agree", () => {
    const fields = wrongAmount("15.00").map((f) =>
      f.id === "total"
        ? { ...f, reviewStatus: "CORRECTED" as const, finalValue: "15.00" }
        : f,
    );
    const cleared = checks.cleared(fields, [], "CUSTOMER_PO");
    expect(cleared.get("total")).toEqual(["total_does_not_add_up"]);
    expect(cleared.get("lines.amount[0]")).toEqual([
      "line_does_not_multiply",
      "total_does_not_add_up",
    ]);
  });

  it("keeps the total's reason when only the amount was typed and the total still differs", () => {
    expect(
      checks.cleared(wrongAmount("15.00"), [], "CUSTOMER_PO").has("total"),
    ).toBe(false);
  });

  it("leaves the reasons of the reader's note alone: a reason the rerun does not decide is not cleared", () => {
    const fields = wrongAmount("15.00").map((f) =>
      f.id === "lines.quantity[0]"
        ? {
            ...f,
            reasons: [
              "line_rows_differ",
              "line_does_not_multiply",
            ] as DocumentFieldReason[],
          }
        : f,
    );
    expect(
      checks.cleared(fields, [], "CUSTOMER_PO").get("lines.quantity[0]"),
    ).toEqual(["line_does_not_multiply"]);
  });
});

describe("DecidedChecks: a dropped line", () => {
  it("is out of the check of its own numbers and of the totals", () => {
    const fields = wrongAmount(undefined, true);
    // Dropping the wrong line leaves line 1: 4.00 against a total of 16.00 does not add up, so the total keeps its reason.
    const withoutZero = checks.cleared(fields, [0], "CUSTOMER_PO");
    expect(withoutZero.has("lines.quantity[0]")).toBe(false);
    expect(withoutZero.get("lines.amount[1]")).toEqual([
      "line_does_not_multiply",
    ]);
    expect(withoutZero.has("total")).toBe(false);
  });

  it("clears the total's reason when what is left adds up to it", () => {
    const fields = wrongAmount(undefined, true).map((f) =>
      f.id === "total" ? { ...f, value: "4.00" } : f,
    );
    expect(checks.cleared(fields, [0], "CUSTOMER_PO").get("total")).toEqual([
      "total_does_not_add_up",
    ]);
  });
});

describe("DecidedChecks: a check that cannot run", () => {
  it("never clears a reason: a missing amount is not a pass", () => {
    const fields = [
      field("lines.quantity", 0, "3", ["line_does_not_multiply"]),
      field("lines.unitPrice", 0, "5.00", ["line_does_not_multiply"]),
      field("lines.amount", 0, null, ["line_does_not_multiply"]),
    ];
    expect([...checks.cleared(fields, [], "CUSTOMER_PO")]).toEqual([]);
  });

  it("clears 'not checked' once the missing number is typed, whatever the check then says", () => {
    const fields = [
      field("lines.quantity", 0, "3", ["line_not_checked"]),
      field("lines.unitPrice", 0, "5.00", ["line_not_checked"]),
      field("lines.amount", 0, null, ["required_missing"], "15.00"),
    ];
    const cleared = checks.cleared(fields, [], "CUSTOMER_PO");
    expect(cleared.get("lines.quantity[0]")).toEqual(["line_not_checked"]);
    expect(cleared.get("lines.unitPrice[0]")).toEqual(["line_not_checked"]);
  });
});

describe("DecidedChecks: a customer that was Spectra", () => {
  it("clears customer_is_supplier when the decided name is someone else", () => {
    const named = field("customerName", null, "Spectra Innovations", [
      "customer_is_supplier",
    ]);
    expect([...checks.cleared([named], [], "CUSTOMER_PO")]).toEqual([]);
    const typed = {
      ...named,
      reviewStatus: "CORRECTED" as const,
      finalValue: "Acme Trading",
    };
    expect(
      checks.cleared([typed], [], "CUSTOMER_PO").get("customerName"),
    ).toEqual(["customer_is_supplier"]);
  });
});

describe("DecidedChecks: the type the fields were read as (A-2)", () => {
  it("runs the PO's checks for a PO, and clears nothing for a type whose checks do not exist yet", () => {
    const fields = wrongAmount("15.00");
    expect(
      checks.cleared(fields, [], "CUSTOMER_PO").has("lines.quantity[0]"),
    ).toBe(true);
    for (const type of [
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ] as const) {
      expect([...checks.cleared(fields, [], type)], type).toEqual([]);
    }
  });
});
