import { describe, expect, it } from "vitest";
import {
  ACCOUNT,
  IBAN,
  NOTHING,
  SWIFT,
  readRows,
  readSheet,
  summaryOf,
} from "../../../../../test/support/payment-box.js";
import type { RuleRowSpec } from "../../../../../test/support/rule-pages.js";

// What a paper can print so that a simpler reader takes a wrong name or a wrong
// number for the vendor's (#633, ADR 0113). A wrong number that is taken as
// printed holds the payments of an innocent vendor, so what is unclear must end
// as "several" or "unclear", and a person types it.

const accountOf = (...rows: RuleRowSpec[]) =>
  summaryOf(readRows(...rows)).bankAccountNo;
const nameOf = (...rows: RuleRowSpec[]) => readRows(...rows).parties.payeeName;

const OTHER = "0000 0000 0002";

describe("a payee's name never holds a number of its account", () => {
  const NAME = "Demo Vendor Pte Ltd";

  it.each([
    ["an account", `${NAME} ${ACCOUNT}`],
    ["an account after a sign", `${NAME} / 0000-0000-0001`],
    ["an IBAN", `${NAME}, ${IBAN}`],
    ["a labelled IBAN", `${NAME} IBAN ${IBAN}`],
    ["a SWIFT code", `${NAME} ${SWIFT}`],
    ["a registration number in brackets", `${NAME} (Reg. No. 000000001A)`],
  ])("when %s follows it", (_what, text) => {
    expect(nameOf([[8, `Beneficiary: ${text}`]])).toBe(NAME);
    expect(
      nameOf([
        [8, "Beneficiary"],
        [30, text],
      ]),
    ).toBe(NAME);
  });

  it("when a cell holds the whole address and the account", () => {
    const cell = `${NAME}\r\n1 Demo Road\r\n${ACCOUNT}`;
    const box = readSheet(["PROFORMA INVOICE"], ["Beneficiary", cell]);
    expect(box.parties.payeeName).toBe(NAME);
  });

  it("nor the words that start the next row of a sheet", () => {
    const box = readSheet(["Beneficiary", NAME], ["EUR account", ACCOUNT]);
    expect(box.parties.payeeName).toBe(NAME);
  });

  it("nor what another block of a printed page says", () => {
    expect(
      nameOf(
        [
          [8, "Beneficiary"],
          [52, "Demo Port, Hall 7"],
        ],
        [[8, NAME]],
      ),
    ).toBe(NAME);
  });

  it("and names nobody when only a number stands there", () => {
    expect(nameOf([[8, `Beneficiary: ${ACCOUNT}`]])).toBeNull();
  });

  it.each([
    "3M Demo Supplies Pte Ltd",
    "Demo Vendor 21 Pte Ltd",
    "Swift Components Ltd",
    "Demo Vendor (S) Pte Ltd",
  ])("and keeps %s whole", (name) => {
    expect(nameOf([[8, `Beneficiary: ${name}`]])).toBe(name);
  });
});

describe("whose account a number is", () => {
  it.each([
    "Your A/C No",
    "Customer A/C No",
    "Customer's Account No",
    "Buyer's bank account",
    "Client account number",
    "Consignee's A/C",
    "Courier account",
    "Freight A/C No",
    "Forwarder's account no",
    "DHL Account No",
    "FedEx A/C #",
    "UPS account",
  ])("%s is not the vendor's", (label) => {
    expect(accountOf([[8, `${label}: ${OTHER}`]])).toBe("none: -");
    expect(
      accountOf(
        [
          [8, label],
          [30, OTHER],
        ],
        [[8, `Account No: ${ACCOUNT}`]],
      ),
    ).toBe(`read: ${ACCOUNT}`);
  });

  it.each([
    ["Your SWIFT", "DEMOZZ99", "swiftCode"],
    ["Buyer's SWIFT Code", "DEMOZZ99", "swiftCode"],
    ["Your IBAN", IBAN, "iban"],
    ["Customer's Bank IBAN", IBAN, "iban"],
    ["Intermediary SWIFT", "DEMOZZ99", "swiftCode"],
    ["Correspondent Bank SWIFT Code", "DEMOZZ99", "swiftCode"],
    ["Intermediary IBAN", IBAN, "iban"],
    ["Correspondent A/C No", OTHER, "bankAccountNo"],
  ])("%s is not the vendor's either", (label, value, key) => {
    for (const box of [
      readRows([[8, `${label}: ${value}`]]),
      readSheet([label, value]),
    ]) {
      expect(summaryOf(box)[key]).not.toMatch(/^read/);
    }
    const beside = readRows(
      [[8, `${label}: ${value}`]],
      [[8, `Account No: ${ACCOUNT}, SWIFT: ${SWIFT}`]],
    );
    expect(summaryOf(beside)).toMatchObject({
      bankAccountNo: `read: ${ACCOUNT}`,
      swiftCode: `read: ${SWIFT}`,
    });
  });

  it.each(["Intermediary: Demo Bank Two", "Correspondent: Demo Bank Two"])(
    "takes %j for the heading of such a bank's details",
    (heading) => {
      const box = readRows([[8, heading]], [[8, "SWIFT: DEMOZZ99"]]);
      expect(summaryOf(box).swiftCode).toBe("unclear: -");
    },
  );

  it("leaves the codes of a bank in between out, and reads the payee's own after it", () => {
    const box = readRows(
      [[8, "Intermediary bank: Demo Bank Two"]],
      [[8, "SWIFT: DEMOZZ99"]],
      [[8, `Account No: ${OTHER}`]],
      [[8, "Beneficiary: Demo Vendor Pte Ltd"]],
      [[8, `Account No: ${ACCOUNT}`]],
      [[8, `SWIFT: ${SWIFT}`]],
    );
    expect(summaryOf(box)).toEqual({
      bankAccountNo: `read: ${ACCOUNT}`,
      swiftCode: `read: ${SWIFT}`,
      iban: "none: -",
    });
  });

  it("does so too when the payee's own come first, and in a column beside them", () => {
    const own: RuleRowSpec[] = [
      [[8, "Beneficiary: Demo Vendor Pte Ltd"]],
      [[8, `SWIFT: ${SWIFT}`]],
    ];
    const between = "Correspondent bank";
    expect(
      summaryOf(readRows(...own, [[8, between]], [[8, "SWIFT: DEMOZZ99"]]))
        .swiftCode,
    ).toBe(`read: ${SWIFT}`);
    expect(
      summaryOf(
        readRows(
          [[60, between]],
          [
            [8, `SWIFT: ${SWIFT}`],
            [60, "SWIFT: DEMOZZ99"],
          ],
        ),
      ).swiftCode,
    ).toBe(`read: ${SWIFT}`);
  });

  it("does not take the words for such a bank in a sentence for the start of its details", () => {
    expect(
      accountOf(
        [[8, "Charges of any intermediary bank are for the buyer"]],
        [[8, `Account No: ${ACCOUNT}`]],
      ),
    ).toBe(`read: ${ACCOUNT}`);
  });
});

describe("an account that is out of use", () => {
  it.each([
    `Old A/C No.: ${OTHER}`,
    `Our previous account: ${OTHER}`,
    `Account No. (closed): ${OTHER}`,
    `Account No.: ${OTHER} (cancelled)`,
    `Account No.: ${OTHER}, no longer in use`,
    `Account No. (not in use): ${OTHER}`,
  ])("is not the one to pay: %s", (line) => {
    expect(accountOf([[8, line]])).toBe("unclear: -");
    expect(accountOf([[8, line]], [[8, `Account No.: ${ACCOUNT}`]])).toBe(
      `read: ${ACCOUNT}`,
    );
  });

  it("says so in the next cell too", () => {
    const box = readSheet(["Account No.", `${OTHER} (closed)`]);
    expect(summaryOf(box).bankAccountNo).toBe("unclear: -");
    const code = readRows([[8, "Old SWIFT code: DEMOZZ99"]]);
    expect(summaryOf(code).swiftCode).toBe("unclear: -");
  });

  it("is not one because the vendor had another name", () => {
    const name = "Demo Vendor Pte Ltd (formerly Demo Trading Company)";
    expect(
      accountOf([[8, `Beneficiary: ${name} Account No: ${ACCOUNT}`]]),
    ).toBe(`read: ${ACCOUNT}`);
  });
});

describe("a number that may be cut short", () => {
  it.each([
    "(001) 00000000",
    "001:00000000",
    "001, 00000000",
    "00000000 (001)",
    "00000000,0001",
    "000000001; 002",
  ])("is a person's to type: %s", (value) => {
    expect(accountOf([[8, `Account No.: ${value}`]])).toBe("unclear: -");
    expect(summaryOf(readSheet(["Account No.", value])).bankAccountNo).toBe(
      "unclear: -",
    );
  });

  it("is so too when its start stands in a cell of its own", () => {
    const box = readSheet(["Account No.", "0001", "00000002"]);
    expect(summaryOf(box).bankAccountNo).toBe("unclear: -");
  });

  it.each([
    "ZZ00 DEMO 0000 0000000001",
    "ZZ00DEMO0000 00000001",
    "ZZ00 0000 000000000000001",
  ])("is so too when it is an IBAN that is not in fours: %s", (value) => {
    expect(summaryOf(readRows([[8, `IBAN: ${value}`]])).iban).toBe(
      "unclear: -",
    );
  });

  it("does not let a number under it take its place", () => {
    expect(accountOf([[8, "Account No.: 12345"]], [[8, OTHER]])).toBe(
      "unclear: -",
    );
    expect(
      accountOf(
        [
          [8, "Account No."],
          [30, "12345"],
        ],
        [[8, OTHER]],
      ),
    ).toBe("unclear: -");
  });
});

describe("a number that goes on, or a second one, in the line under it", () => {
  const labelled = (...under: RuleRowSpec[]) =>
    accountOf(
      [
        [8, "Account No."],
        [30, ACCOUNT],
      ],
      ...under,
    );

  it.each([
    ["a second account", OTHER],
    ["a second account after its currency", `SGD ${OTHER}`],
    ["the rest of a long number", "0001"],
  ])("asks a person about %s", (_what, line) => {
    expect(labelled([[30, line]])).toBe("several: -");
    expect(accountOf([[8, `Account No: ${ACCOUNT}`]], [[8, line]])).toBe(
      "several: -",
    );
  });

  it("looks at that line also when a label closes the value's own", () => {
    expect(
      accountOf(
        [[8, `Account No.: ${ACCOUNT} Currency: USD`]],
        [[8, `${OTHER} Currency: SGD`]],
      ),
    ).toBe("several: -");
  });

  it("looks past a currency in a line of its own", () => {
    expect(labelled([[30, "(USD)"]], [[30, OTHER]])).toBe("several: -");
  });

  it("finds one in a cell of several lines", () => {
    expect(accountOf([[8, `Account No: ${ACCOUNT}\n${OTHER}`]])).toBe(
      "several: -",
    );
  });

  it.each<[string, RuleRowSpec[]]>([
    ["with a label of its own", [[[30, `PI No: ${OTHER}`]]]],
    [
      "with a label to its left",
      [
        [
          [8, "Telephone"],
          [30, OTHER],
        ],
      ],
    ],
    [
      "with words nobody knows to its left",
      [
        [
          [8, "Warehouse code"],
          [30, OTHER],
        ],
      ],
    ],
    ["that says something else", [[[30, "Demo Bank, Main Branch"]]]],
    [
      "after a line that says something else",
      [[[30, "Demo Bank"]], [[30, OTHER]]],
    ],
    ["further down the page", [[], [[30, OTHER]]]],
    ["in another block", [[[70, OTHER]]]],
  ])("leaves a line alone %s", (_which, rows) => {
    expect(labelled(...rows)).toBe(`read: ${ACCOUNT}`);
  });

  describe("when the number shares its cell with a name", () => {
    const cell = `Demo Vendor Pte Ltd A/C ${ACCOUNT}`;

    it.each(["SWIFT", "SWIFT code:", "Bank Code"])(
      "leaves alone the value of the next row's %s",
      (label) => {
        const box = readSheet(["Beneficiary", cell], [label, "DEMOZZ00"]);
        expect(summaryOf(box).bankAccountNo).toBe(`read: ${ACCOUNT}`);
      },
    );

    it("still asks about a second one, with no label or one in another block", () => {
      const second = readSheet(["Beneficiary", cell], ["", OTHER]);
      expect(summaryOf(second).bankAccountNo).toBe("several: -");
      expect(
        accountOf(
          [
            [8, "Remarks"],
            [52, `A/C ${ACCOUNT}`],
          ],
          [
            [8, "Origin"],
            [52, OTHER],
          ],
        ),
      ).toBe("several: -");
    });
  });

  it("reads an IBAN under an account number as what it is", () => {
    const box = readRows(
      [
        [8, "Account No."],
        [30, ACCOUNT],
      ],
      [[30, IBAN]],
    );
    expect(summaryOf(box)).toEqual({
      bankAccountNo: `read: ${ACCOUNT}`,
      swiftCode: "none: -",
      iban: "read: ZZ00DEMO00000000000001",
    });
  });
});

describe("words around a SWIFT code", () => {
  it.each([
    "PAYMENT BY SWIFT TRANSFER",
    "SWIFT COPY REQUIRED",
    "SWIFT MESSAGES ON REQUEST",
    "SWIFT: N/A",
    "SWIFT CODE: NONE",
    "SWIFT code: not applicable",
  ])("%j holds none", (text) => {
    expect(summaryOf(readRows([[8, text]]))).toEqual(NOTHING);
  });

  it.each([
    "SWIFT: SEE BELOW",
    "SWIFT CODE: PROVIDED",
    "SWIFT: DEMOSGS",
    "SWIFT: Demo Bank DEMOSGSG",
    "SWIFT: USD DEMOSGSG",
  ])("%j says something that a person has to look at", (text) => {
    expect(summaryOf(readRows([[8, text]]))).toEqual({
      ...NOTHING,
      swiftCode: "unclear: -",
    });
  });

  it.each([
    "DEMOZZ00 / DEMOYY11",
    "DEMOZZ00, DEMOYY11",
    "DEMOZZ00 (USD) DEMOYY11 (SGD)",
    "DEMOSGSG or DEMOHKHH",
    "DEMOSGSG (USD) / DEMOHKHH (SGD)",
  ])("%j is never one code of the two", (text) => {
    expect(summaryOf(readRows([[8, `SWIFT: ${text}`]])).swiftCode).toBe(
      "several: -",
    );
  });

  it("reads one printed in groups after its label", () => {
    expect(
      summaryOf(readRows([[8, "SWIFT code: DEMO ZZ 00 XXX"]])).swiftCode,
    ).toBe(`read: ${SWIFT}`);
  });
});

describe("the labels of a payee", () => {
  it.each([
    "Account Name",
    "Bank Account Name",
    "Beneficiary Account Name",
    "USD Account Name",
    "Current account holder",
  ])("%s names one, and no number", (label) => {
    const box = readRows(
      [
        [8, label],
        [30, "Demo Vendor Pte Ltd"],
      ],
      [
        [8, "Account No."],
        [30, ACCOUNT],
      ],
    );
    expect(box.parties.payeeName).toBe("Demo Vendor Pte Ltd");
    expect(summaryOf(box).bankAccountNo).toBe(`read: ${ACCOUNT}`);
  });

  it.each([
    "Please make payment to: Spectra Demo Pte Ltd",
    "Please transfer to: Spectra Demo Pte Ltd",
    "Kindly remit to: Spectra Demo Pte Ltd",
  ])("%j asks for us to be paid, and is not made out to us", (text) => {
    expect(readRows([[8, text]]).parties).toMatchObject({
      payeeIsUs: true,
      madeOutToUs: false,
    });
  });

  it.each([
    "PAYMENT TO BE MADE IN ADVANCE",
    "Payment to be made by telegraphic transfer to our account",
    "Please send a copy to: Spectra Demo Pte Ltd",
  ])("%j names nobody", (text) => {
    expect(readRows([[8, text]]).parties).toEqual({
      payeeName: null,
      payeeIsUs: false,
      madeOutToUs: false,
      payeeFromPicture: false,
    });
  });

  it("does not take a vendor for us because its name mentions us", () => {
    expect(
      readRows([[8, "Beneficiary: Demo Vendor Ltd, for Spectra's PO 7"]])
        .parties,
    ).toMatchObject({
      payeeName: "Demo Vendor Ltd",
      payeeIsUs: false,
    });
  });
});

describe("signs in columns of their own", () => {
  it.each([":", "USD", "(USD)"])("looks past %j to the number", (sign) => {
    expect(
      accountOf([
        [8, "Account No."],
        [25, sign],
        [30, ACCOUNT],
      ]),
    ).toBe(`read: ${ACCOUNT}`);
  });

  it("looks past a colon and a currency together", () => {
    expect(
      accountOf([
        [8, "Account No."],
        [22, ":"],
        [25, "USD"],
        [30, ACCOUNT],
      ]),
    ).toBe(`read: ${ACCOUNT}`);
  });
});

it("reads the short word for an account before its number, with no colon", () => {
  expect(accountOf([[8, `USD A/C ${ACCOUNT}`]])).toBe(`read: ${ACCOUNT}`);
});
