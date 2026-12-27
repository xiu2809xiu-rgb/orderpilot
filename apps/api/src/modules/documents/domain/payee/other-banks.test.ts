import { describe, expect, it } from "vitest";
import {
  ACCOUNT,
  SWIFT,
  readRows,
  summaryOf,
} from "../../../../../test/support/payment-box.js";
import {
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import { PaymentBoxReader } from "./payment-box-reader.js";

// The details of a bank between the customer and the payee are not the payee's
// (#633, ADR 0113). Every number here is made up.

const OTHER = "0000 0000 0002";
const OWN: RuleRowSpec[] = [
  [[8, `Account No: ${ACCOUNT}`]],
  [[8, `SWIFT: ${SWIFT}`]],
];
const PAYEES = {
  bankAccountNo: `read: ${ACCOUNT}`,
  swiftCode: `read: ${SWIFT}`,
};

describe("a paper that names no such bank", () => {
  it.each([
    "Intermediary bank: N/A",
    "Intermediary bank: NIL",
    "Intermediary Bank: Not required",
    "Correspondent bank: -",
    "5. Intermediary bank charges are for the buyer.",
    "Intermediary bank charges are borne by the remitter.",
    "Correspondent bank charges: for buyer",
    "Intermediary bank details will follow by email",
  ])("keeps the payee's details after %j", (line) => {
    expect(summaryOf(readRows([[8, line]], ...OWN))).toMatchObject(PAYEES);
  });

  it("does so when the word for none stands in the next column", () => {
    expect(
      summaryOf(
        readRows(
          [
            [8, "Intermediary Bank"],
            [30, "N/A"],
          ],
          ...OWN,
        ),
      ),
    ).toMatchObject(PAYEES);
  });

  it("does not hide a second account behind such a line", () => {
    expect(
      summaryOf(
        readRows(
          ...OWN,
          [[8, "Intermediary bank charges are borne by the buyer."]],
          [[8, `New account no: ${OTHER}`]],
        ),
      ).bankAccountNo,
    ).toBe("several: -");
  });
});

describe("a paper that names one", () => {
  const between: RuleRowSpec[] = [
    [[8, "Intermediary bank: Demo Bank Two"]],
    [[8, "SWIFT: DEMOZZ99"]],
    [[8, `A/C No: ${OTHER}`]],
  ];

  it.each([
    "Beneficiary: Demo Vendor Pte Ltd",
    "Beneficiary bank: Demo Bank",
    "BANK DETAILS",
  ])("goes back to the payee's at %j", (line) => {
    expect(summaryOf(readRows(...between, [[8, line]], ...OWN))).toMatchObject(
      PAYEES,
    );
  });

  it.each(["Agent bank:", "Cover bank details:", "Corresponding bank:"])(
    "knows it by %j too",
    (label) => {
      expect(
        summaryOf(
          readRows(
            ...OWN,
            [[8, `${label} Demo Bank Two`]],
            [[8, "SWIFT: DEMOZZ99"]],
          ),
        ).swiftCode,
      ).toBe(PAYEES.swiftCode);
    },
  );

  it("tells the two apart in two columns, whichever comes first", () => {
    const columns = (left: string[], right: string[]) =>
      readRows(
        ...left.map((text, at): RuleRowSpec => [
          [8, text],
          [55, right[at] ?? ""],
        ]),
      );
    const own = ["BENEFICIARY BANK", `A/C No: ${ACCOUNT}`, `SWIFT: ${SWIFT}`];
    const others = ["INTERMEDIARY BANK", `A/C No: ${OTHER}`, "SWIFT: DEMOZZ99"];
    expect(summaryOf(columns(own, others))).toMatchObject(PAYEES);
    expect(summaryOf(columns(others, own))).toMatchObject(PAYEES);
  });

  it("asks a person when only that bank's details stand there", () => {
    expect(summaryOf(readRows(...between))).toMatchObject({
      bankAccountNo: "unclear: -",
      swiftCode: "unclear: -",
    });
  });

  it("holds for the rest of its page, and not for the next one", () => {
    expect(summaryOf(readRows(...between, ...OWN)).bankAccountNo).toBe(
      "unclear: -",
    );
    const twoPages = new PaymentBoxReader().read(rulePages(between, OWN));
    expect(summaryOf(twoPages)).toMatchObject(PAYEES);
  });
});
