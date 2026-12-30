import { describe, expect, it } from "vitest";
import {
  ACCOUNT,
  IBAN,
  readRows,
  readSheet,
  summaryOf,
} from "../../../../../test/support/payment-box.js";
import type { RuleRowSpec } from "../../../../../test/support/rule-pages.js";

// Accounts that a paper names in a sentence (#633, ADR 0113). A changed account
// is often announced like that, beside the old one in its box. None of them is
// taken as printed, and none goes by without a person. Every number is made up.

const OTHER = "0000 0000 0002";
const labelled: RuleRowSpec = [[8, `Account No.: ${ACCOUNT}`]];
const accountOf = (...rows: RuleRowSpec[]) =>
  summaryOf(readRows(...rows)).bankAccountNo;

describe("a sentence that names another account", () => {
  it.each([
    `Please remit to ${OTHER}`,
    `Our account has changed to ${OTHER}`,
    `Note: from 1 January pay into ${OTHER} only`,
    `New bank details: Demo Bank ${OTHER}`,
    `Kindly transfer the money to our new one, ${OTHER}`,
    `A/C ${ACCOUNT} is closed. Use ${OTHER}`,
    `Old A/C closed, the new one is ${OTHER}`,
    `Please pay USD 12500000 to account ${OTHER}`,
  ])("asks a person: %s", (sentence) => {
    expect(accountOf(labelled, [[8, sentence]])).toBe("several: -");
    expect(accountOf([[8, sentence]], labelled)).toBe("several: -");
  });

  it("is unclear when nothing else is found", () => {
    expect(accountOf([[8, `Please remit to ${OTHER}`]])).toBe("unclear: -");
    const box = readRows([[8, `Please remit to ${IBAN}`]]);
    expect(summaryOf(box).iban).toBe("unclear: -");
  });

  it("does so with the number under the sentence or beside it", () => {
    const sentence = "Please note our new account:";
    expect(accountOf(labelled, [[8, sentence]], [[8, OTHER]])).toBe(
      "several: -",
    );
    const sheet = readSheet(["Account No.", ACCOUNT], ["Now pay to", OTHER]);
    expect(summaryOf(sheet).bankAccountNo).toBe("several: -");
  });

  it("does so in a line of its own in a cell", () => {
    const cell = `Demo Vendor Pte Ltd\nWe have moved to a new bank account ${OTHER}`;
    const sheet = readSheet(["Account No.", ACCOUNT], ["Remarks", cell]);
    expect(summaryOf(sheet).bankAccountNo).toBe("several: -");
  });

  it("changes nothing when it names the same account again", () => {
    expect(accountOf(labelled, [[8, `Please remit to ${ACCOUNT}`]])).toBe(
      `read: ${ACCOUNT}`,
    );
  });
});

describe("a sentence with a number that is no account of the payee", () => {
  it.each([
    "Please quote our invoice no. 10012345 with your payment",
    "Payment for P/O 4500012345 is due in 30 days",
    "Payment against proforma 10012345",
    "Remittance advice by fax to 0000 0000",
    "Bank charges are for the buyer, call 0000 0000",
    "Total payable USD 12500000",
    "Payment is due on 20270115",
    "Your account with us is 10012345",
    "The customer's account 10012345 will be debited",
    "Pay to our branch in Demo City 000001",
    `Goods leave the warehouse with note ${OTHER}`,
  ])("asks nobody: %s", (sentence) => {
    expect(accountOf([[8, sentence]])).toBe("none: -");
    expect(accountOf(labelled, [[8, sentence]])).toBe(`read: ${ACCOUNT}`);
  });

  it("asks nobody about a number under a bank's name", () => {
    expect(accountOf(labelled, [], [[8, "Demo Bank"]], [[8, OTHER]])).toBe(
      `read: ${ACCOUNT}`,
    );
  });

  it("asks nobody about an account that is only named as closed", () => {
    expect(accountOf(labelled, [[8, `Payee previously at ${OTHER}`]])).toBe(
      `read: ${ACCOUNT}`,
    );
  });
});
