import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { FIXTURE_PO } from "../../../../../test/support/segments.js";
import { FieldsAssembler, type SetChecks } from "./fields-assembler.js";
import type { ModelCell } from "./po-model-schema.js";
import type { FieldsAnswer } from "./set-answer.js";

// The one assembler, driven with the sets it has not been given a reader for
// yet (A-2, ADR 0096). The PO's own tests (po-extraction.test.ts) run the same
// class through its PO binding and pass untouched.

const said = (text: string, ...at: string[]): ModelCell => ({
  text,
  at,
  certainty: "clear",
});

/** A set with no check of its own: the checks of each type come with its commit. */
const NO_CHECKS: SetChecks = { apply: () => false };

const packing = new FieldsAssembler(
  DOCUMENT_FIELD_SETS.PACKING_LIST,
  NO_CHECKS,
);
const pi = new FieldsAssembler(DOCUMENT_FIELD_SETS.PROFORMA_INVOICE, NO_CHECKS);

const packingAnswer = (over: Partial<FieldsAnswer> = {}): FieldsAnswer => ({
  header: {
    packingListNumber: said("PO-ZZ-1001", "s3"),
    packingListDate: null,
    poNumber: said("PO-ZZ-1001", "s3"),
    customerName: said("Zarnoth Trading Ltd", "s1"),
    shipTo: null,
  },
  lines: [
    {
      partNumber: said("ZZ-PART-1", "s14"),
      description: said("Synthetic widget", "s15"),
      quantity: said("10", "s16"),
    },
  ],
  totals: { totalQuantity: said("10", "s16") },
  warnings: [],
  ...over,
});

describe("FieldsAssembler over a field set", () => {
  it("reads a packing list by its own keys, in its own order, and finds no price key to read", () => {
    const out = packing.assemble(packingAnswer(), FIXTURE_PO);
    if (!out.ok) throw new Error(out.reason);
    expect(out.lines).toBe(1);
    expect(out.fields.map((f) => f.id)).toEqual([
      "packingListNumber",
      "poNumber",
      "customerName",
      "lines.partNumber[0]",
      "lines.description[0]",
      "lines.quantity[0]",
      "totalQuantity",
    ]);
    const quantity = out.fields.find((f) => f.id === "lines.quantity[0]");
    expect(quantity).toMatchObject({
      key: "lines.quantity",
      group: "lines",
      required: true,
      value: "10",
      evidence: "exact",
    });
    const total = out.fields.find((f) => f.id === "totalQuantity");
    expect(total).toMatchObject({ group: "totals", required: false });
  });

  it("makes a required key that is not printed a field at 0 with required_missing, by the set's own required keys (S9, the assembler's half)", () => {
    const out = packing.assemble(
      packingAnswer({
        header: {
          packingListNumber: null,
          packingListDate: null,
          poNumber: null,
          customerName: null,
          shipTo: null,
        },
      }),
      FIXTURE_PO,
    );
    if (!out.ok) throw new Error(out.reason);
    const missing = out.fields.filter((f) =>
      f.reasons.includes("required_missing"),
    );
    expect(missing.map((f) => f.id).sort()).toEqual([
      "packingListNumber",
      "poNumber",
    ]);
    for (const field of missing) {
      expect(field).toMatchObject({
        value: null,
        confidence: 0,
        uncertain: true,
      });
    }
    // customerName is optional on a packing list: the consignee may be a forwarder.
    expect(out.fields.some((f) => f.id === "customerName")).toBe(false);
  });

  it("asks for a packing list's part number and quantity when no line is left, and for a PI's price too", () => {
    const noLines = packingAnswer({ lines: [] });
    const packed = packing.assemble(noLines, FIXTURE_PO);
    if (!packed.ok) throw new Error(packed.reason);
    expect(
      packed.fields
        .filter((f) => f.lineIndex === 0)
        .map((f) => f.id)
        .sort(),
    ).toEqual(["lines.partNumber[0]", "lines.quantity[0]"]);

    const priced = pi.assemble(
      {
        header: {},
        lines: [],
        totals: {},
        warnings: [],
      },
      FIXTURE_PO,
    );
    if (!priced.ok) throw new Error(priced.reason);
    expect(
      priced.fields
        .filter((f) => f.lineIndex === 0)
        .map((f) => f.id)
        .sort(),
    ).toEqual([
      "lines.partNumber[0]",
      "lines.quantity[0]",
      "lines.unitPrice[0]",
    ]);
  });

  it("refuses an answer over the set's own line limit: 40 lines for a packing list, 30 for a PI", () => {
    const line = {
      partNumber: said("ZZ-PART-1", "s14"),
      description: null,
      quantity: said("10", "s16"),
    };
    const lines = (n: number) => Array.from({ length: n }, () => line);
    expect(
      packing.assemble(packingAnswer({ lines: lines(40) }), FIXTURE_PO).ok,
    ).toBe(true);
    expect(
      packing.assemble(packingAnswer({ lines: lines(41) }), FIXTURE_PO),
    ).toEqual({ ok: false, reason: "lines_over_limit" });
    expect(
      pi.assemble(
        { header: {}, lines: lines(30), totals: {}, warnings: [] },
        FIXTURE_PO,
      ).ok,
    ).toBe(true);
    expect(
      pi.assemble(
        { header: {}, lines: lines(31), totals: {}, warnings: [] },
        FIXTURE_PO,
      ),
    ).toEqual({ ok: false, reason: "lines_over_limit" });
  });

  it("refuses an answer that says too_many_lines, whatever its count", () => {
    expect(
      packing.assemble(
        packingAnswer({ warnings: ["too_many_lines"] }),
        FIXTURE_PO,
      ),
    ).toEqual({ ok: false, reason: "lines_over_limit" });
  });

  it("takes a model's own warning word only when it is an extraction warning", () => {
    const out = packing.assemble(
      packingAnswer({ warnings: ["other", "made_up_word"] }),
      FIXTURE_PO,
    );
    if (!out.ok) throw new Error(out.reason);
    expect(out.warnings).toEqual(["other"]);
  });
});
