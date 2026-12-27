import { describe, expect, it } from "vitest";
import {
  readRows,
  readSheet,
  summaryOf,
} from "../../../../../test/support/payment-box.js";
import type { PaymentBox } from "./payment-box.js";

// Boxes as papers print them, each read whole: who is paid, and every detail
// (#633, ADR 0113). They were laid out in the reviews of this reader, and each
// is here because a rule could be taken away without another test noticing.
// Every name and number is made up.

const LTD = "Demo Vendor Ltd";
const PTE = "Demo Vendor Pte Ltd";
const FIRST = "000000000001";
const SECOND = "000000000002";
const READ = `read: ${FIRST}`;
const SEVERAL = "several: -";
const UNCLEAR = "unclear: -";
const NONE = "none: -";

interface Reading {
  readonly payee?: string;
  readonly account?: string;
  readonly swift?: string;
  readonly iban?: string;
}

/** The whole answer, so that a detail nobody expected fails the test as well. */
function expectReading(box: PaymentBox, reading: Reading): void {
  expect({ payee: box.parties.payeeName, ...summaryOf(box) }).toEqual({
    payee: reading.payee ?? null,
    bankAccountNo: reading.account ?? NONE,
    swiftCode: reading.swift ?? NONE,
    iban: reading.iban ?? NONE,
  });
}

/** One text, or texts with where each starts, in percent of the page's width. */
type Row = string | [number, string][];
type Page = [what: string, rows: Row[], reading: Reading];
type Sheet = [what: string, rows: string[][], reading: Reading];

const readPage = (rows: readonly Row[]) =>
  readRows(
    ...rows.map((row): [number, string][] =>
      typeof row === "string" ? [[8, row]] : row,
    ),
  );

describe("a box that says it plainly", () => {
  it.each<Page>([
    [
      "in one paragraph, with a postcode in it",
      [
        `Our bank details: Demo Bank, 1 Demo Road, Singapore 049999. Account name: ${LTD}. Account number: ${FIRST}. SWIFT code: DEMOSGSG.`,
      ],
      { payee: `${LTD}.`, account: READ, swift: "read: DEMOSGSG" },
    ],
    [
      "with the currency between a label and its number",
      [`Beneficiary: ${LTD} A/C:USD ${FIRST}`],
      { payee: LTD, account: READ },
    ],
    [
      "with no space before the number",
      [`Beneficiary: ${LTD} Acct.${FIRST}`],
      { payee: LTD, account: READ },
    ],
    [
      "with a city behind the code",
      ["SWIFT Code DEMOSGSG Singapore"],
      { swift: "read: DEMOSGSG" },
    ],
    [
      "without a colon",
      [`Beneficiary: ${PTE}`, "SWIFT DEMOSGSG"],
      { payee: PTE, swift: "read: DEMOSGSG" },
    ],
    [
      "with an address in the next column",
      [
        [
          [8, "Account No."],
          [55, "Demoville 518000, Demoland"],
        ],
        FIRST,
      ],
      { account: READ },
    ],
    [
      "with an address under it, in capitals",
      [`ACCOUNT NO: ${FIRST}`, "1 DEMO ROAD, SINGAPORE 000001"],
      { account: READ },
    ],
    [
      "with the branch between a label and its number",
      [
        [
          [8, "Account No:"],
          [30, "(Central Branch)"],
          [50, FIRST],
        ],
      ],
      { account: READ },
    ],
    [
      "with a routing number in the next column",
      [
        [
          [8, "Account Number"],
          [35, "Routing Number"],
        ],
        [
          [8, FIRST],
          [35, "000000000"],
        ],
      ],
      { account: READ },
    ],
    [
      "with routing numbers under it",
      [
        `Account Name: ${LTD}`,
        `Account Number: ${FIRST}`,
        "Routing Number (ACH): 000000000",
        "Wire Routing Number: 000000000",
      ],
      { payee: LTD, account: READ },
    ],
    [
      "in columns, one of them on two lines",
      [
        [
          [8, "Beneficiary"],
          [30, "Bank"],
          [55, "Account No"],
        ],
        [[30, "Demo Bank Singapore"]],
        [
          [8, LTD],
          [55, FIRST],
        ],
      ],
      { payee: LTD, account: READ },
    ],
  ])("is read %s", (_what, rows, reading) => {
    expectReading(readPage(rows), reading);
  });

  it.each<Sheet>([
    [
      "with the goods right under it",
      [
        ["Account No.", FIRST],
        ["100001", "Demo keyboard", "10", "5.00"],
      ],
      { account: READ },
    ],
    [
      "with the payee's address under the name",
      [
        ["Beneficiary", "", "", "", "Demo Vendor Supplies Ltd"],
        ["Beneficiary Add.", "", "", "", "1 Demo Road"],
      ],
      { payee: "Demo Vendor Supplies Ltd" },
    ],
  ])("is read in a sheet %s", (_what, rows, reading) => {
    expectReading(readSheet(...rows), reading);
  });

  it("knows whom a letter is written to", () => {
    const { parties } = readPage(["To,", "Spectra Demo Pte Ltd"]);
    expect(parties.madeOutToUs).toBe(true);
  });
});

describe("a box with more than one number of a kind", () => {
  it.each<Page>([
    [
      "one row for each currency",
      [
        [
          [8, "Bank"],
          [30, "Currency"],
          [45, "Account No."],
          [70, "SWIFT"],
        ],
        [
          [8, "Demo Bank"],
          [30, "USD"],
          [45, FIRST],
          [70, "DEMOZZ00XXX"],
        ],
        [
          [8, "Demo Bank"],
          [30, "SGD"],
          [45, SECOND],
          [70, "DEMOZZ00XXX"],
        ],
      ],
      { account: SEVERAL, swift: "read: DEMOZZ00XXX" },
    ],
    [
      "two accounts in one sentence",
      [`Please remit to our account ${FIRST} (USD) or ${SECOND} (SGD).`],
      { account: SEVERAL },
    ],
    [
      "a second number under the line of the first",
      [`Account No.: ${FIRST} SWIFT: DEMOZZ00`, SECOND],
      { account: SEVERAL, swift: "read: DEMOZZ00" },
    ],
    [
      "a currency beside each",
      [
        [
          [8, "Account No.:"],
          [30, FIRST],
          [50, "Currency:"],
          [62, "USD"],
        ],
        [
          [30, SECOND],
          [50, "Currency:"],
          [62, "SGD"],
        ],
      ],
      { account: SEVERAL },
    ],
    [
      "an arrow from the old one to the new one",
      [`Account No.: ${FIRST} -> ${SECOND}`],
      { account: SEVERAL },
    ],
  ])("leaves the choice to a person: %s", (_what, rows, reading) => {
    expectReading(readPage(rows), reading);
  });

  it("leaves an IBAN that a line cuts in two to a person", () => {
    expectReading(
      readSheet(["IBAN", "ZZ00 DEMO 0000 | 0000 0001"], ["SWIFT", "DEMOZZ00"]),
      { swift: "read: DEMOZZ00", iban: SEVERAL },
    );
  });
});

describe("a box that cannot be read for certain", () => {
  /** The digits of a Chinese or Japanese keyboard, which are not 0 and 1. */
  const FULL_WIDTH = `${"\uff10".repeat(11)}\uff11`;

  it.each<Page>([
    [
      "a number beside the accounts department",
      ["Accounts Dept: 65000000"],
      { account: UNCLEAR },
    ],
    [
      "a tax number where the account should stand",
      ["Account No.:", "TRN 100000000000003"],
      { account: UNCLEAR },
    ],
    [
      "the details of the bank between the two",
      [
        "Intermediary Bank (if required):",
        "Bank Name: Demo Bank",
        "Account No: 0000 0000 0001",
        "SWIFT: DEMOZZ00XXX",
      ],
      { account: UNCLEAR, swift: UNCLEAR },
    ],
    [
      "digits of another keyboard behind the payee",
      [`Beneficiary: ${LTD} ${FULL_WIDTH}`],
      { payee: LTD, account: UNCLEAR },
    ],
    [
      "a number in boxes",
      [
        [
          [8, "Account No.:"],
          [30, "0000"],
          [36, "0000"],
          [42, "0001"],
        ],
      ],
      { account: UNCLEAR },
    ],
    [
      "an IBAN whose groups are not its own",
      [`Beneficiary: ${PTE}`, "IBAN: ZZ00 DEMO 000000 00000001"],
      { payee: PTE, account: UNCLEAR, iban: UNCLEAR },
    ],
    [
      "a dot inside the number",
      [`Beneficiary: ${PTE}`, "Account No.: 0000 0000 .01"],
      { payee: PTE, account: UNCLEAR },
    ],
  ])("asks a person about %s", (_what, rows, reading) => {
    expectReading(readPage(rows), reading);
  });

  it.each<Sheet>([
    [
      "a bank's name before the code in one cell",
      [["SWIFT", "Demo Bank DEMOSGSG"]],
      { swift: UNCLEAR },
    ],
    [
      "a number the spreadsheet turned into a power of ten",
      [
        ["Beneficiary", PTE],
        ["Account No", "1.00000000001E+11"],
        ["SWIFT", "DEMOZZ00XXX"],
      ],
      { payee: PTE, account: UNCLEAR, swift: "read: DEMOZZ00XXX" },
    ],
  ])("asks a person about a sheet with %s", (_what, rows, reading) => {
    expectReading(readSheet(...rows), reading);
  });
});

describe("a box without what it seems to hold", () => {
  it.each<Page>([
    [
      "a phone number behind the payee's name",
      [`Beneficiary: ${LTD} +${FIRST}`],
      { payee: LTD },
    ],
    ["a name behind the payee's country", [`Beneficiary Country: ${PTE}`], {}],
    [
      "a name beside the payee's company number",
      [
        [
          [8, "Beneficiary UEN:"],
          [45, PTE],
        ],
      ],
      {},
    ],
  ])("takes nothing from %s", (_what, rows, reading) => {
    expectReading(readPage(rows), reading);
  });

  it("points nowhere for a detail that is not there", () => {
    const { details } = readPage([`Account No: ${FIRST}`]);
    const nowhere = { found: "none", page: null, box: null, segmentIds: [] };
    expect(details.filter(({ found }) => found === "none")).toEqual([
      { key: "swiftCode", ...nowhere },
      { key: "iban", ...nowhere },
    ]);
  });
});
