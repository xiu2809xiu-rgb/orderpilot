import { describe, expect, it } from "vitest";
import {
  ACCOUNT,
  IBAN,
  SWIFT,
  readRows,
  readSheet,
  summaryOf,
} from "../../../../../test/support/payment-box.js";
import type { RuleRowSpec } from "../../../../../test/support/rule-pages.js";

// Where a paper prints the value of a label, and which other numbers stand near
// it (#633, ADR 0113). Every number here is made up.

const OTHER = "0000 0000 0002";
const accountOf = (...rows: RuleRowSpec[]) =>
  summaryOf(readRows(...rows)).bankAccountNo;
const accountIn = (...rows: string[][]) =>
  summaryOf(readSheet(...rows)).bankAccountNo;

describe("two accounts of one payee", () => {
  it("are found in two columns, one for each currency", () => {
    const row = (a: string, b: string, c: string): RuleRowSpec => [
      [8, a],
      [30, b],
      [60, c],
    ];
    expect(
      accountOf(
        row("Currency", "USD", "SGD"),
        row("Account No.", ACCOUNT, OTHER),
      ),
    ).toBe("several: -");
    expect(
      summaryOf(readRows(row("IBAN", IBAN, "ZZ00 DEMO 0000 0000 0000 02")))
        .iban,
    ).toBe("several: -");
  });

  it.each<[string, string[][]]>([
    ["beside each other", [["Account No.", "USD", ACCOUNT, "SGD", OTHER]]],
    ["with a label each", [["USD Account", ACCOUNT, "SGD Account", OTHER]]],
    [
      "under each other",
      [
        ["Account No", ACCOUNT],
        ["RMB Account", OTHER],
      ],
    ],
    [
      "with the currency in place of a label",
      [["Account No.:"], ["USD:", ACCOUNT], ["SGD:", OTHER]],
    ],
  ])("are found in a sheet %s", (_how, rows) => {
    expect(accountIn(...rows)).toBe("several: -");
  });
});

describe("a value that does not stand beside its label", () => {
  it.each<[string, RuleRowSpec[]]>([
    [
      "under it, with a telephone number in the next column",
      [
        [
          [8, "Account No."],
          [55, "+65 0000 0000"],
        ],
        [],
        [[8, ACCOUNT]],
      ],
    ],
    [
      "under it, with an address in the next column",
      [
        [
          [8, "Account No."],
          [55, "Demo Town 000000, Demoland"],
        ],
        [],
        [[8, ACCOUNT]],
      ],
    ],
    ["a little to the right under it", [[[8, "Account No."]], [[12, ACCOUNT]]]],
    [
      "in the other half of the page, with nothing nearer",
      [
        [
          [8, "Account No."],
          [60, ACCOUNT],
        ],
      ],
    ],
  ])("is read %s", (_where, rows) => {
    expect(accountOf(...rows)).toBe(`read: ${ACCOUNT}`);
  });

  it("is read in a table that puts it under the middle of its label", () => {
    const box = readRows(
      [
        [20, "IBAN"],
        [70, "SWIFT"],
      ],
      [
        [13, IBAN],
        [68, SWIFT],
      ],
    );
    expect(summaryOf(box)).toMatchObject({
      iban: "read: ZZ00DEMO00000000000001",
      swiftCode: `read: ${SWIFT}`,
    });
  });

  it("is a person's to judge when other words stand before it, and nothing better is there", () => {
    expect(
      accountOf([
        [8, "Account No."],
        [60, "Demo Town 000000, Demoland"],
      ]),
    ).toBe("unclear: -");
  });
});

describe("a number printed in pieces", () => {
  it.each<[string, RuleRowSpec[]]>([
    [
      "with gaps between its groups",
      [
        [
          [8, "Account No."],
          [30, "0000"],
          [36, "0000"],
          [42, "0001"],
        ],
      ],
    ],
    [
      "with its currency above it",
      [
        [
          [8, "Account No."],
          [30, "USD"],
        ],
        [[30, ACCOUNT]],
      ],
    ],
  ])("is a person's to type %s", (_how, rows) => {
    expect(accountOf(...rows)).toBe("unclear: -");
  });

  it("is not made of what stands after words", () => {
    expect(
      accountOf(
        [
          [8, "Account No."],
          [30, "to be advised"],
        ],
        [[30, "2 pages"]],
      ),
    ).toBe("none: -");
  });
});

describe("a number that the rules cannot read", () => {
  it.each([
    ["an account that is too short", "Account No.: 12 345", "bankAccountNo"],
    [
      "an IBAN with a digit missing",
      "IBAN: ZZ0 DEMO 0000 0000 0000 01",
      "iban",
    ],
    ["a number for a code", "SWIFT code: 0000", "swiftCode"],
  ])("is a person's to look at: %s", (_what, text, key) => {
    expect(summaryOf(readRows([[8, text]]))[key]).toBe("unclear: -");
    const [label = "", value = ""] = text.split(": ");
    expect(summaryOf(readSheet([label, value]))[key]).toBe("unclear: -");
  });

  it("is shown where it stands", () => {
    const [account] = readSheet(["Account No.", "12 345"]).details;
    expect(account).toMatchObject({ page: 1, segmentIds: ["s2"] });
  });

  it.each([
    "Account No.: to be advised",
    "SWIFT code: not applicable",
    "Payment by T/T to our bank account within 30 days",
    "PAYMENT BY SWIFT WITHIN 30 DAYS OF 27 DEC 2026",
  ])("is not there in %j", (text) => {
    expect(summaryOf(readRows([[8, text]]))).toEqual({
      bankAccountNo: "none: -",
      swiftCode: "none: -",
      iban: "none: -",
    });
  });
});

describe("the name of a payee", () => {
  const NAME = "Demo Vendor Supplies Ltd";

  it("is the one in the merged cell of its row, and not the label of the next", () => {
    const merged = readSheet(
      ["Beneficiary:", "", "", "", NAME],
      ["Bankers", "", "", "", "Demo Bank"],
    );
    expect(merged.parties.payeeName).toBe(NAME);
    const wide = readSheet(
      ["Beneficiary", "", "", "", "", NAME, "", "", "", ""],
      ["Add.", "", "", "", "", "1 Demo Road", "", "", "", ""],
    );
    expect(wide.parties.payeeName).toBe(NAME);
  });
});
