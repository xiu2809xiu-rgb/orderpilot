import { describe, expect, it } from "vitest";
import { detailsIn } from "./bank-detail-text.js";

// What stands after a label of a payment box, read by its shape (#633, ADR
// 0113). Every number here is made up.

const valuesOf = (key: Parameters<typeof detailsIn>[0], text: string) =>
  detailsIn(key, text).map((found) => `${found.key} ${found.value}`);

describe("an account number", () => {
  it.each([
    ["in one piece", "000000000001", "000000000001"],
    ["in groups", ": 0000 0000 0001", "0000 0000 0001"],
    ["with hyphens", "000-000001-0", "000-000001-0"],
    ["with a letter in front", "A0000001", "A0000001"],
    ["before a currency", "0000 0000 0001 USD", "0000 0000 0001"],
    ["before a note", "0000 0000 0001 (USD account)", "0000 0000 0001"],
    ["after its own number", "1: 0000 0000 0001", "0000 0000 0001"],
  ])("is read %s", (_how, text, value) => {
    expect(valuesOf("bankAccountNo", text)).toEqual([`bankAccountNo ${value}`]);
  });

  it("is two when two stand there", () => {
    expect(
      valuesOf("bankAccountNo", "0000 0000 0001 (USD), 0000 0000 0002 (SGD)"),
    ).toEqual(["bankAccountNo 0000 0000 0001", "bankAccountNo 0000 0000 0002"]);
  });

  it.each([
    ["nothing", ""],
    ["a word", ": on request"],
    ["too few digits", "00012"],
    ["a sentence", "see the bank letter of 2 pages"],
  ])("is not read from %s", (_what, text) => {
    expect(detailsIn("bankAccountNo", text)).toEqual([]);
  });

  it("is an IBAN when an IBAN stands after its label", () => {
    expect(valuesOf("bankAccountNo", "ZZ00 DEMO 0000 0000 0000 01")).toEqual([
      "iban ZZ00DEMO00000000000001",
    ]);
  });
});

describe("a SWIFT code", () => {
  it.each([
    ["of eleven characters", "DEMOZZ00XXX", "DEMOZZ00XXX"],
    ["of eight", ": DEMOZZ00", "DEMOZZ00"],
    ["in small letters with a digit", "demozz00xxx", "DEMOZZ00XXX"],
    ["in groups", "DEMO ZZ 00 XXX", "DEMOZZ00XXX"],
    ["before a word", "DEMOZZ00XXX (Demo Bank)", "DEMOZZ00XXX"],
  ])("is read %s", (_how, text, value) => {
    expect(valuesOf("swiftCode", text)).toEqual([`swiftCode ${value}`]);
  });

  it.each([
    ["nothing", ""],
    ["words of eight letters in small letters", "provided on request"],
    ["a word that is too short", "DEMO"],
    [
      "a long line that only spells one across its words",
      "DEMO ZZ IS WRITTEN HERE",
    ],
  ])("is not read from %s", (_what, text) => {
    expect(detailsIn("swiftCode", text)).toEqual([]);
  });
});

describe("an IBAN", () => {
  it.each([
    ["in one piece", "ZZ00DEMO00000000000001", "ZZ00DEMO00000000000001"],
    [
      "in groups of four",
      "ZZ00 DEMO 0000 0000 0000 01",
      "ZZ00DEMO00000000000001",
    ],
    ["in small letters", "zz00demo00000000000001", "ZZ00DEMO00000000000001"],
    [
      "before a currency",
      "ZZ00 DEMO 0000 0000 0000 01 USD",
      "ZZ00DEMO00000000000001",
    ],
  ])("is read %s", (_how, text, value) => {
    expect(valuesOf("iban", text)).toEqual([`iban ${value}`]);
  });

  it.each([
    ["nothing", ""],
    ["a plain account number", "0000 0000 0001"],
    ["a word", "not applicable"],
  ])("is not read from %s", (_what, text) => {
    expect(detailsIn("iban", text)).toEqual([]);
  });
});

it("looks at the start of a long text only", () => {
  expect(
    detailsIn("bankAccountNo", `${"word ".repeat(40)}0000 0000 0001`),
  ).toEqual([]);
});
