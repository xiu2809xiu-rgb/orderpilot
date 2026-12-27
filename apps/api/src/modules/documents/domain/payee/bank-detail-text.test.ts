import { describe, expect, it } from "vitest";
import { bankDetailCodeOf } from "@orderpilot/shared";
import {
  LINE_BREAK,
  beforeDetails,
  detailsAtStart,
  detailsIn,
  isRestOfNumber,
} from "./bank-detail-text.js";
import { NOT_SWIFT_CODES } from "./payment-box-words.js";

// What stands after a label of a payment box, read by its shape (#633, ADR
// 0113). Every number here is made up.

const valuesOf = (key: Parameters<typeof detailsIn>[0], text: string) =>
  detailsIn(key, text).map((found) => `${found.key} ${found.value}`);
const accounts = (...values: string[]) =>
  values.map((value) => `bankAccountNo ${value}`);
const ibans = (...values: string[]) => values.map((value) => `iban ${value}`);
const swifts = (...values: string[]) =>
  values.map((value) => `swiftCode ${value}`);

const EN_DASH = "\u2013";

describe("an account number", () => {
  it.each([
    ["in one piece", "000000000001", "000000000001"],
    ["in groups", ": 0000 0000 0001", "0000 0000 0001"],
    ["with hyphens", "000-000001-0", "000-000001-0"],
    ["with hyphens between spaces", "000 - 000001 - 0", "000 000001 0"],
    ["with another dash", `000${EN_DASH}000001${EN_DASH}0`, "000-000001-0"],
    ["with a letter in front", "A0000001", "A0000001"],
    [
      "with a letter in its last group",
      "0000 00000001.01X",
      "0000 00000001.01X",
    ],
    ["with a short part before a slash", "0000/000001", "0000/000001"],
    ["before a currency", "0000 0000 0001 USD", "0000 0000 0001"],
    ["with its currency joined to it", "0000000001/USD", "0000000001"],
    ["with its currency joined in front", "USD-0000000001", "0000000001"],
    ["with its currency run into it", "USD0000000001", "0000000001"],
    ["with its currency in brackets", "0000000001(USD)", "0000000001"],
    ["before a note", "0000 0000 0001 (USD account)", "0000 0000 0001"],
    ["after its own number", "1: 0000 0000 0001", "0000 0000 0001"],
  ])("is read %s", (_how, text, value) => {
    expect(valuesOf("bankAccountNo", text)).toEqual(accounts(value));
  });

  it.each([
    [
      "with a currency each",
      "0000 0000 0001 (USD), 0000 0000 0002 (SGD)",
      ["0000 0000 0001", "0000 0000 0002"],
    ],
    [
      "joined by a slash",
      "0000000001/0000000002",
      ["0000000001", "0000000002"],
    ],
    ["side by side", "000000001 000000002", ["000000001", "000000002"]],
  ])("is two when two stand there %s", (_how, text, values) => {
    expect(valuesOf("bankAccountNo", text)).toEqual(accounts(...values));
  });

  it.each([
    [
      "a last group with a letter",
      "0000 000001 01X",
      ["0000 000001 01X", "0000 000001"],
    ],
    ["a letter of its own", "00000001 X", ["00000001 X", "00000001"]],
    [
      "a new line in its cell",
      `0000 0000${LINE_BREAK}0001`,
      ["0000 0000 0001", "0000 0000"],
    ],
  ])(
    "is given both ways when it could end before %s",
    (_what, text, values) => {
      expect(valuesOf("bankAccountNo", text)).toEqual(accounts(...values));
    },
  );

  it.each([
    ["nothing", ""],
    ["a word", ": on request"],
    ["too few digits", "00012"],
    ["a sentence", "see the bank letter of 2 pages"],
    ["more digits than an account has", "0".repeat(35)],
  ])("is not read from %s", (_what, text) => {
    expect(detailsIn("bankAccountNo", text)).toEqual([]);
  });

  it("is an IBAN when an IBAN stands after its label", () => {
    expect(valuesOf("bankAccountNo", "ZZ00 DEMO 0000 0000 0000 01")).toEqual(
      ibans("ZZ00DEMO00000000000001"),
    );
  });

  it("ends where an IBAN starts", () => {
    expect(
      valuesOf("bankAccountNo", "0000 0000 0001 ZZ00 DEMO 0000 0000 0000 01"),
    ).toEqual([
      ...accounts("0000 0000 0001"),
      ...ibans("ZZ00DEMO00000000000001"),
    ]);
  });
});

describe("a SWIFT code", () => {
  it.each([
    ["of eleven characters", "DEMOZZ00XXX", "DEMOZZ00XXX"],
    ["of eight", ": DEMOZZ00", "DEMOZZ00"],
    ["in small letters with a digit", "demozz00xxx", "DEMOZZ00XXX"],
    ["in groups", "DEMO ZZ 00 XXX", "DEMOZZ00XXX"],
    ["in groups after a colon", ": DEMO ZZ 00 XXX", "DEMOZZ00XXX"],
    ["before a word", "DEMOZZ00XXX (Demo Bank)", "DEMOZZ00XXX"],
    ["after a word, when it holds a digit", "see DEMOZZ00", "DEMOZZ00"],
    ["of letters only, with a real country in it", "DEMOSGSG", "DEMOSGSG"],
    ["with the head office's branch apart", "DEMOSGSG XXX", "DEMOSGSGXXX"],
  ])("is read %s", (_how, text, value) => {
    expect(valuesOf("swiftCode", text)).toEqual(swifts(value));
  });

  it("is given both ways when three letters after it are a branch or a word", () => {
    expect(valuesOf("swiftCode", "DEMOSGSG DEM")).toEqual(
      swifts("DEMOSGSGDEM", "DEMOSGSG"),
    );
  });

  it.each([
    ["nothing", ""],
    ["words of eight letters in small letters", "provided on request"],
    ["one such word", "provided"],
    ["a word that is too short", "DEMO"],
    ["a word in capitals with no country in it", "TRANSFER"],
    ["several words in capitals", "SEE BELOW FOR THE CODE"],
    [
      "a long line that only spells one across its words",
      "DEMO ZZ IS WRITTEN HERE",
    ],
  ])("is not read from %s", (_what, text) => {
    expect(detailsIn("swiftCode", text)).toEqual([]);
  });

  it("is not read from letters alone where nobody asked for a code", () => {
    expect(detailsIn("swiftCode", "DEMOSGSG", false)).toEqual([]);
    expect(detailsIn("swiftCode", "DEMOZZ00", false)).toHaveLength(1);
  });

  it.each([...NOT_SWIFT_CODES])(
    "is not read from %s, which only its spelling would refuse",
    (word) => {
      expect(bankDetailCodeOf("swiftCode", word)).toBeNull();
      const country = new Intl.DisplayNames(["en"], {
        type: "region",
        fallback: "none",
      }).of(word.slice(4, 6));
      expect(country).toBeDefined();
      expect(detailsIn("swiftCode", word)).toEqual([]);
    },
  );
});

describe("an IBAN", () => {
  it.each([
    ["in one piece", "ZZ00DEMO00000000000001"],
    ["in groups of four", "ZZ00 DEMO 0000 0000 0000 01"],
    ["in small letters", "zz00demo00000000000001"],
    ["before a currency", "ZZ00 DEMO 0000 0000 0000 01 USD"],
    ["before a word in brackets", "ZZ00 DEMO 0000 0000 0000 01 (Euro)"],
  ])("is read %s", (_how, text) => {
    expect(valuesOf("iban", text)).toEqual(ibans("ZZ00DEMO00000000000001"));
  });

  it("is given both ways when a word of four letters follows its last whole group", () => {
    expect(valuesOf("iban", "ZZ00 DEMO 0000 0000 0001 EURO")).toEqual(
      ibans("ZZ00DEMO000000000001", "ZZ00DEMO000000000001EURO"),
    );
  });

  it("is given both ways when a new line could end it", () => {
    expect(valuesOf("iban", `ZZ00 DEMO 0000 0000${LINE_BREAK}0000 01`)).toEqual(
      ibans("ZZ00DEMO00000000", "ZZ00DEMO00000000000001"),
    );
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

describe("a line under a value", () => {
  it.each([
    ["0000 0000 0002", ["0000 0000 0002"]],
    ["SGD 000-000002-0", ["000-000002-0"]],
    ["1 Demo Road, Singapore 000001", []],
    ["Demo Bank, Main Branch", []],
  ])("%j starts with these details: %j", (line, values) => {
    expect(
      detailsAtStart("bankAccountNo", line).map(({ value }) => value),
    ).toEqual(values);
  });

  it.each([
    ["0001", true],
    ["01 USD", true],
    ["USD", false],
    ["2 pages", false],
    ["", false],
  ])("%j is the rest of a number: %s", (line, isRest) => {
    expect(isRestOfNumber(line)).toBe(isRest);
  });
});

describe("a name before a detail", () => {
  it.each([
    ["Demo Vendor Pte Ltd 0000 0000 0001", "Demo Vendor Pte Ltd "],
    [
      "Demo Vendor Pte Ltd, ZZ00 DEMO 0000 0000 0000 01",
      "Demo Vendor Pte Ltd, ",
    ],
    ["Demo Vendor Pte Ltd DEMOZZ00XXX", "Demo Vendor Pte Ltd "],
    ["Demo Vendor 21 Pte Ltd", "Demo Vendor 21 Pte Ltd"],
    ["THAILAND DEMO VENDOR CO", "THAILAND DEMO VENDOR CO"],
  ])("%j ends as %j", (text, name) => {
    expect(beforeDetails(text)).toBe(name);
  });
});
