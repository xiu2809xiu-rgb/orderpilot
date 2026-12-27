import { describe, expect, it } from "vitest";
import {
  ACCOUNT,
  IBAN,
  SWIFT,
  readRows,
  readSheet,
  summaryOf,
} from "../../../../../test/support/payment-box.js";

// The labels of a payment box as papers write them (#633, ADR 0113), each in a
// line with its value and in a cell beside it. Every number here is made up.

const NAME = "Demo Vendor Pte Ltd";
const LETTERS = "DEMOSGSG";

/** What a label finds when its value stands after it, and when it stands in the next cell. */
const both = (label: string, value: string) => [
  readRows([[8, `${label} ${value}`]]),
  readSheet([label, value]),
];

describe("two names of one label", () => {
  it.each([
    ["A/C No. / IBAN:", ACCOUNT, { bankAccountNo: `read: ${ACCOUNT}` }],
    ["IBAN / Account No:", ACCOUNT, { bankAccountNo: `read: ${ACCOUNT}` }],
    [
      "Bank Account Number (IBAN):",
      ACCOUNT,
      { bankAccountNo: `read: ${ACCOUNT}` },
    ],
    ["Account No./IBAN:", IBAN, { iban: "read: ZZ00DEMO00000000000001" }],
    ["SWIFT Code/BIC Code:", LETTERS, { swiftCode: `read: ${LETTERS}` }],
    ["SWIFT / IFSC Code:", SWIFT, { swiftCode: `read: ${SWIFT}` }],
    ["SWIFT or ABA:", SWIFT, { swiftCode: `read: ${SWIFT}` }],
    ["SWIFT CODE (BIC):", LETTERS, { swiftCode: `read: ${LETTERS}` }],
  ])("%s is read as the one that stands there", (label, value, found) => {
    const nothing = {
      bankAccountNo: "none: -",
      swiftCode: "none: -",
      iban: "none: -",
    };
    for (const box of both(label, value)) {
      expect(summaryOf(box)).toEqual({ ...nothing, ...found });
    }
  });

  it("asks a person when the name and the number stand together", () => {
    const text = `Account Name and Number: ${NAME} ${ACCOUNT}`;
    const box = readRows([[8, text]]);
    expect(box.parties.payeeName).toBe(NAME);
    expect(summaryOf(box).bankAccountNo).toBe("unclear: -");
  });
});

describe("the words for an account", () => {
  it.each([
    "Account No.",
    "Account Nos.",
    "Account Num",
    "Accounts No",
    "Acct.",
    "Acc No.",
    "A/C",
    "A/C #",
    "Bank A/C",
    "Our Bank Account",
    "Company A/C",
    "Beneficiary A/C",
    "Beneficiary's Account No.",
    "Account No. of the beneficiary",
    "USD A/C",
    "US$ Account No.",
    "RMB Account",
    "Account No. (USD)",
    "New account no",
    "Bank account no 账号",
    "AccountNo.",
    "A/CNo.",
    "Account Nbr",
    "Bank Account Nr.",
    "C/A No.",
    "CA No",
    "A/C (USD)",
    "A/C USD",
    "A/C -",
    "Account -",
  ])("%s asks for one", (label) => {
    for (const box of [
      ...both(label, ACCOUNT),
      ...both(`${label}:`, ACCOUNT),
    ]) {
      expect(summaryOf(box).bankAccountNo).toBe(`read: ${ACCOUNT}`);
    }
  });

  it("asks a person whose account it is after a word nobody knows", () => {
    expect(summaryOf(readSheet(["Demo Bank A/C", ACCOUNT])).bankAccountNo).toBe(
      "unclear: -",
    );
  });
});

it.each(["SwiftCode", "SWIFT_CODE", "BICcode", "Bank SwiftCode"])(
  "%s asks for a SWIFT code",
  (label) => {
    for (const box of both(`${label}:`, SWIFT)) {
      expect(summaryOf(box).swiftCode).toBe(`read: ${SWIFT}`);
    }
  },
);

describe("the words for a payee", () => {
  it.each([
    "Beneficiary",
    "Beneficiary's Name",
    "Beneficiary Company Name",
    "Beneficiary Full Name",
    "Payee Company Name",
    "Account Holder's Name",
    "A/C Holder",
    "Account Name (Beneficiary)",
    "Beneficiary (in English)",
    "Beneficiary Name & Address",
    "BENEFICIARY NAME AND ADDRESS",
    "Beneficiary 受益人",
    "Beneficiary（收款人）",
  ])("%s asks for one", (label) => {
    for (const box of [...both(`${label}:`, NAME), readSheet([label, NAME])]) {
      expect(box.parties.payeeName).toBe(NAME);
    }
  });

  it.each([
    "Beneficiary Country: Demoland",
    "Beneficiary Code: DV01",
    "Beneficiary Add.: 1 Demo Road",
    "Beneficiary UEN: 000000001A",
    "Beneficiary's Country: Demoland",
    "Buyer's account name: Demo Customer Ltd",
    "Your account name: Demo Customer Ltd",
  ])("%s names nobody, so our own paper stays ours", (line) => {
    const own = [8, "Beneficiary: Spectra Demo Pte Ltd"] as const;
    expect(readRows([own], [[8, line]]).parties).toMatchObject({
      payeeName: "Spectra Demo Pte Ltd",
      payeeIsUs: true,
    });
    expect(readRows([[8, line]]).parties.payeeName).toBeNull();
  });
});

describe("the words for who a paper is made out to", () => {
  it.each([
    "Bill To / Ship To:",
    "Bill To/Ship To",
    "Sold To & Ship To:",
    "Buyer/Consignee:",
    "Customer (Bill To):",
    "M/s.",
    "M/S:",
    "TO: M/S",
    "To Messrs",
    "To M/s.",
  ])("%s heads our name, beside it or under it", (label) => {
    const ours = "Spectra Demo Pte Ltd";
    for (const box of [
      ...both(label, ours),
      readRows([[8, label]], [[8, ours]]),
    ]) {
      expect(box.parties.madeOutToUs).toBe(true);
    }
  });

  it("does not take the company of a payment box for the customer", () => {
    const box = readRows(
      [[8, "Bill to: Demo Customer Ltd"]],
      [[8, "Company Name: Spectra Demo Pte Ltd"]],
      [[8, `Account No: ${ACCOUNT}`]],
    );
    expect(box.parties.madeOutToUs).toBe(false);
  });
});

it.each(["Room 0101, Demo Tower", "Unit 7 Demo Park", "Date: 27 Dec 2026"])(
  "takes %j under a payee's empty label for no name",
  (line) => {
    const box = readRows([[8, "Beneficiary:"]], [[8, line]]);
    expect(box.parties.payeeName).toBeNull();
  },
);

it("reads wide letters, digits and signs as plain ones", () => {
  const box = readRows(
    [[8, "Ｂｅｎｅｆｉｃｉａｒｙ：Demo Vendor Pte Ltd"]],
    [[8, "Ａ／Ｃ　Ｎｏ．：００００００００００００１"]],
  );
  expect(box.parties.payeeName).toBe(NAME);
  expect(box.printedValue("bankAccountNo")).toBe("0000000000001");
});
