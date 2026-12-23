import {
  DOCUMENT_FIELD_SETS,
  PO_DOCUMENT_FIELD_KINDS,
  PO_DOCUMENT_REQUIRED_KEYS,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { AccuracyScorer } from "./accuracy-scorer.js";
import { MATCH_CRITICAL_KEYS, PO_PROFILE, profileOf } from "./field-profile.js";

const given = (id: string, value: string, confidence = 0.95) => ({
  id,
  value,
  confidence,
});

describe("the field profile of the PO", () => {
  it("is built from the constants the scorer always used", () => {
    expect(PO_PROFILE.kinds).toBe(PO_DOCUMENT_FIELD_KINDS);
    expect([...PO_PROFILE.required]).toEqual([...PO_DOCUMENT_REQUIRED_KEYS]);
    expect([...PO_PROFILE.critical]).toEqual([...MATCH_CRITICAL_KEYS]);
    expect(PO_PROFILE.lineNeeds).toEqual([
      "lines.partNumber",
      "lines.quantity",
      "lines.unitPrice",
    ]);
    expect(PO_PROFILE.currencyMustMatch).toBe(true);
    expect(PO_PROFILE.notRead.size).toBe(0);
    expect(profileOf("CUSTOMER_PO")).toBe(PO_PROFILE);
  });

  it("is what new AccuracyScorer() uses", () => {
    const truth = [{ id: "poNumber", value: "PO-1" }];
    expect(new AccuracyScorer().scoreDocument(truth, [])).toEqual(
      new AccuracyScorer(PO_PROFILE).scoreDocument(truth, []),
    );
    expect(() =>
      new AccuracyScorer().scoreDocument([{ id: "piNumber", value: "x" }], []),
    ).toThrow("does not know: piNumber");
  });
});

describe("the field profile of each other type", () => {
  it("takes the keys of the type's own set, and no key of another type", () => {
    for (const type of [
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ] as const) {
      const profile = profileOf(type);
      expect(Object.keys(profile.kinds)).toEqual([
        ...DOCUMENT_FIELD_SETS[type].keys,
      ]);
      expect([...profile.required]).toEqual([
        ...DOCUMENT_FIELD_SETS[type].requiredKeys,
      ]);
    }
    expect(profileOf("PROFORMA_INVOICE").kinds).not.toHaveProperty(
      "totalQuantity",
    );
    expect(profileOf("PACKING_LIST").kinds).not.toHaveProperty("piNumber");
  });

  it("holds the four match-critical keys of a PI and an invoice, and two of a packing list", () => {
    const four = [...MATCH_CRITICAL_KEYS].sort();
    expect([...profileOf("PROFORMA_INVOICE").critical].sort()).toEqual(four);
    expect([...profileOf("SALES_INVOICE").critical].sort()).toEqual(four);
    expect([...profileOf("PACKING_LIST").critical].sort()).toEqual([
      "lines.partNumber",
      "lines.quantity",
    ]);
  });

  it("holds no not-read key among its keys", () => {
    for (const type of [
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ] as const) {
      const profile = profileOf(type);
      for (const key of profile.notRead.keys()) {
        expect(profile.kinds).not.toHaveProperty(key);
      }
    }
    expect([...profileOf("PROFORMA_INVOICE").notRead.keys()]).toEqual([
      "bankBeneficiary",
      "bankName",
      "bankAccountNo",
      "swiftCode",
    ]);
    expect(profileOf("SALES_INVOICE").notRead.size).toBe(0);
  });

  it("scores a right, a missed and a wrong value of each type", () => {
    const pi = new AccuracyScorer(profileOf("PROFORMA_INVOICE")).scoreDocument(
      [
        { id: "piNumber", value: "PI-1" },
        { id: "validUntil", value: "2026-11-01" },
        { id: "customerName", value: "Acme" },
      ],
      [given("piNumber", "PI-1"), given("customerName", "Other")],
    );
    expect(pi.fields.map((f) => f.verdict)).toEqual([
      "correct",
      "missed",
      "wrong",
    ]);
    const inv = new AccuracyScorer(profileOf("SALES_INVOICE")).scoreDocument(
      [{ id: "invoiceNumber", value: "INV-1" }],
      [given("invoiceNumber", "INV-1")],
    );
    expect(inv.fields[0]?.verdict).toBe("correct");
    const pl = new AccuracyScorer(profileOf("PACKING_LIST")).scoreDocument(
      [{ id: "totalQuantity", value: "12" }],
      [given("totalQuantity", "12.0")],
    );
    expect(pl.fields[0]?.verdict).toBe("correct");
  });

  it("scores a packing list's line right with no price and no currency", () => {
    const truth = [
      { id: "lines.partNumber[0]", value: "AB-1" },
      { id: "lines.quantity[0]", value: "5" },
    ];
    const read = [
      given("lines.partNumber[0]", "AB-1"),
      given("lines.quantity[0]", "5"),
    ];
    const pl = new AccuracyScorer(profileOf("PACKING_LIST")).scoreDocument(
      truth,
      read,
    );
    expect(pl.lines).toEqual([{ index: 0, correct: true }]);
    expect(pl.documentCorrect).toBe(true);
    // The PO's rules would call the same line wrong, which is why a profile exists.
    expect(() => new AccuracyScorer().scoreDocument(truth, read)).not.toThrow();
    expect(
      new AccuracyScorer().scoreDocument(truth, read).lines[0]?.correct,
    ).toBe(false);
  });

  it("scores a PI's line wrong when its currency is wrong", () => {
    const truth = [
      { id: "currency", value: "USD" },
      { id: "lines.partNumber[0]", value: "AB-1" },
      { id: "lines.quantity[0]", value: "5" },
      { id: "lines.unitPrice[0]", value: "2.50" },
    ];
    const read = (currency: string) => [
      given("currency", currency),
      given("lines.partNumber[0]", "AB-1"),
      given("lines.quantity[0]", "5"),
      given("lines.unitPrice[0]", "2.5"),
    ];
    const scorer = new AccuracyScorer(profileOf("PROFORMA_INVOICE"));
    expect(scorer.scoreDocument(truth, read("USD")).lines[0]?.correct).toBe(
      true,
    );
    expect(scorer.scoreDocument(truth, read("EUR")).lines[0]?.correct).toBe(
      false,
    );
  });

  it("throws on a truth id that is not a key of the type", () => {
    expect(() =>
      new AccuracyScorer(profileOf("PROFORMA_INVOICE")).scoreDocument(
        [{ id: "totalQuantity", value: "1" }],
        [],
      ),
    ).toThrow("does not know: totalQuantity");
    expect(() =>
      new AccuracyScorer(profileOf("PACKING_LIST")).scoreDocument(
        [{ id: "lines.cartons[0]", value: "1" }],
        [],
      ),
    ).toThrow("does not know: lines.cartons[0]");
  });
});
