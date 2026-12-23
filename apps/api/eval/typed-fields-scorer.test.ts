import { describe, expect, it } from "vitest";
import { profileOf } from "./field-profile.js";
import { TypedFieldsScorer } from "./typed-fields-scorer.js";

const given = (id: string, value: string | null, confidence = 0.95) => ({
  id,
  value,
  confidence,
});

const pi = new TypedFieldsScorer(profileOf("PROFORMA_INVOICE"));
const pl = new TypedFieldsScorer(profileOf("PACKING_LIST"));

describe("the scorer of a PI", () => {
  const truth = [
    { id: "piNumber", value: "PI-1" },
    { id: "bankName", value: "Fake Bank" },
    { id: "swiftCode", value: "FAKESGSG" },
  ];

  it("never scores a bank detail as missed, and lists the ones it set aside", () => {
    const scored = pi.score(truth, [given("piNumber", "PI-1")]);
    expect(scored.score.fields.map((f) => [f.id, f.verdict])).toEqual([
      ["piNumber", "correct"],
    ]);
    expect(scored.notRead).toEqual(["bankName", "swiftCode"]);
    expect(scored.readNotScored).toEqual([]);
    expect(scored.score.invented).toEqual([]);
  });

  it("keeps a value given for a bank detail as an invented one, at its confidence", () => {
    const scored = pi.score(truth, [
      given("piNumber", "PI-1"),
      given("bankName", "Fake Bank", 0.95),
      given("swiftCode", "FAKESGSG", 0.5),
    ]);
    expect(scored.score.invented).toEqual([
      { id: "bankName", confident: true },
      { id: "swiftCode", confident: false },
    ]);
    expect(scored.readNotScored).toEqual([]);
  });

  it("throws on a truth key of another type, though the packing list's own are set aside", () => {
    expect(() => pi.score([{ id: "totalCartons", value: "3" }], [])).toThrow(
      "does not know: totalCartons",
    );
    expect(() => pi.score([{ id: "totalQuantity", value: "3" }], [])).toThrow(
      "does not know: totalQuantity",
    );
    expect(() =>
      pi.score([{ id: "lines.cartons[0]", value: "3" }], []),
    ).toThrow("does not know: lines.cartons[0]");
  });
});

describe("the scorer of a packing list", () => {
  const truth = [
    { id: "packingListNumber", value: "PL-1" },
    { id: "lines.cartons[0]", value: "2" },
    { id: "lines.grossWeight[1]", value: "6.0" },
    { id: "totalCartons", value: "4" },
    { id: "totalGrossWeight", value: "12.0" },
  ];

  it("never scores a carton or a weight as missed, and lists all four kinds it set aside", () => {
    const scored = pl.score(truth, [given("packingListNumber", "PL-1")]);
    expect(scored.score.fields).toHaveLength(1);
    expect(scored.notRead).toEqual([
      "lines.cartons[0]",
      "lines.grossWeight[1]",
      "totalCartons",
      "totalGrossWeight",
    ]);
  });

  it("lists a value given for one of them as read but not scored: not missed, not invented", () => {
    const scored = pl.score(truth, [
      given("packingListNumber", "PL-1"),
      given("lines.cartons[0]", "2"),
      given("totalCartons", "5", 0.95),
      given("totalGrossWeight", null),
    ]);
    expect(scored.readNotScored).toEqual(["lines.cartons[0]", "totalCartons"]);
    expect(scored.score.invented).toEqual([]);
    expect(scored.score.fields.every((f) => f.verdict === "correct")).toBe(
      true,
    );
  });

  it("still counts a value on a key outside its set as invented", () => {
    const scored = pl.score(truth, [
      given("packingListNumber", "PL-1"),
      given("bankName", "Fake Bank", 0.95),
    ]);
    expect(scored.score.invented).toEqual([
      { id: "bankName", confident: true },
    ]);
  });

  it("throws on a bank detail, which is a PI's not-read key and no key of a packing list", () => {
    expect(() => pl.score([{ id: "bankName", value: "x" }], [])).toThrow(
      "does not know: bankName",
    );
  });
});

describe("the scorer of an invoice", () => {
  it("sets nothing aside", () => {
    const scored = new TypedFieldsScorer(profileOf("SALES_INVOICE")).score(
      [{ id: "invoiceNumber", value: "INV-1" }],
      [given("invoiceNumber", "INV-1")],
    );
    expect(scored.notRead).toEqual([]);
    expect(scored.readNotScored).toEqual([]);
    expect(scored.score.documentCorrect).toBe(true);
  });
});
