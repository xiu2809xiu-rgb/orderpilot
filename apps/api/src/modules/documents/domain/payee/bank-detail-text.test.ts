import { describe, expect, it } from "vitest";
import { bankDetailCodeOf } from "@orderpilot/shared";
import {
  beforeDetails,
  detailsAfter,
  detailsIn,
  holdsNumber,
  isAtStart,
} from "./bank-detail-text.js";
import { NOT_SWIFT_CODES } from "./payment-box-words.js";
import { LINE_BREAK } from "./printed-groups.js";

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
    ["with the decimals of a sheet", "000000000001.00", "000000000001"],
    ["before a date", "0000 0000 0001, 2026-12-27", "0000 0000 0001"],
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
    ["a telephone number", "+65 0000 0000"],
    ["a date", "27/12/2026"],
    ["a date the other way round", "2026.12.27"],
    ["more digits than an account has", "0".repeat(35)],
  ])("is not read from %s", (_what, text) => {
    expect(detailsIn("bankAccountNo", text)).toEqual([]);
  });

  it.each([
    ["rounded", "1.23457E+11"],
    ["rounded to one digit", "1E+15"],
    ["with a comma between its thousands", "123,000,000,001"],
  ])("is not sure when a sheet wrote it %s", (_how, text) => {
    expect(detailsIn("bankAccountNo", text)).toMatchObject([
      { value: text, sure: false },
    ]);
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
    ["before the bank's name", "DEMOSGSG - Demo Bank", "DEMOSGSG"],
    ["before the bank's town", "DEMOSGSG Singapore", "DEMOSGSG"],
    ["after the word is", "is DEMOSGSG", "DEMOSGSG"],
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
    ["the name of a company", "TELECOMS LTD"],
  ])("is not read from %s", (_what, text) => {
    expect(detailsIn("swiftCode", text)).toEqual([]);
  });

  it("is not read from letters alone where nobody asked for a code", () => {
    expect(detailsIn("swiftCode", "DEMOSGSG", "no")).toEqual([]);
    expect(detailsIn("swiftCode", "DEMOZZ00", "no")).toHaveLength(1);
  });

  it.each([
    ["other words in capitals", "clearly", "DEMOSGSG DEMO BANK", false],
    ["the word bank", "clearly", "DEMOSGSG Bank of Demo", false],
    ["a word in small letters", "clearly", "DEMOSGSG Singapore", true],
    ["one, when the label may be a word", "maybe", "DEMOSGSG Singapore", false],
  ] as const)(
    "of letters only is sure or not by what follows it: %s",
    (_what, asked, text, sure) => {
      expect(detailsIn("swiftCode", text, asked)).toMatchObject([
        { value: "DEMOSGSG", sure },
      ]);
    },
  );

  it("is not read from the next sentence", () => {
    const text = ". SHIPMENT WITHIN 7 DAYS";
    expect(detailsIn("swiftCode", text, "maybe")).toEqual([]);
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

describe("the words before a number", () => {
  it.each([
    ["0000 0000 0002", true],
    ["SGD 0000 0000 0002", true],
    ["Account (SGD): 0000 0000 0002", true],
    ["DEMO 0000 0000 0002", true],
    ["DEMO: 0000 0000 0002", false],
    ["Reg. No.: 0000 0000 0002", false],
    ["1 Demo Road, Singapore 000001", false],
  ])("leave it at the start of %j: %s", (text, atStart) => {
    const [found] = detailsIn("bankAccountNo", text);
    expect(found && isAtStart(text, found)).toBe(atStart);
  });
});

describe("a line beside or under a value", () => {
  const VALUE = "0000 0000 0001";
  const added = (line: string) =>
    detailsAfter("bankAccountNo", VALUE, line).map(({ value }) => value);

  it.each([
    ["a second one", "0000 0000 0002", ["0000 0000 0002"]],
    ["one with its currency", "SGD 000-000002-0", ["000-000002-0"]],
    ["the rest of a long one", "0001", [`${VALUE} 0001`]],
    ["the rest and a currency", "01 USD", [`${VALUE} 01 USD`]],
  ])("adds %s", (_what, line, values) => {
    expect(added(line)).toEqual(values);
  });

  it.each([
    ["an address", "1 Demo Road, Singapore 000001"],
    ["a bank", "Demo Bank, Main Branch"],
    ["a currency", "USD"],
    ["words with a number", "2 pages"],
    ["nothing", ""],
  ])("adds nothing for %s", (_what, line) => {
    expect(added(line)).toEqual([]);
  });

  it("is no rest of a number when it is a SWIFT code", () => {
    expect(added("DEMOZZ00")).toEqual([]);
  });
});

it.each([
  ["12 345", true],
  ["ZZ00 DEMO", false],
  ["to be advised", false],
])("says whether %j prints a number: %s", (text, holds) => {
  expect(holdsNumber(text)).toBe(holds);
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
