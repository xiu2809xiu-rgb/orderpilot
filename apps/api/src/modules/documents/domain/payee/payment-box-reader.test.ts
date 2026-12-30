import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inspect } from "node:util";
import { BANK_DETAIL_KEYS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  DEMO_DIRECTORY,
  readTruth,
} from "../../../../../test/support/oracle-answer.js";
import {
  ACCOUNT,
  IBAN,
  NOTHING,
  SWIFT,
  readRows,
  summaryOf,
} from "../../../../../test/support/payment-box.js";
import {
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import { PdfReaderProcess } from "../../reader/pdf-reader-process.js";
import { GridIndexer } from "../grid-layer.js";
import type { ReadPage } from "../extraction/segment-index.js";
import { TextLayerIndexer } from "../text-layer-indexer.js";
import { PayeeRules } from "./payee-rules.js";
import { PaymentBoxReader } from "./payment-box-reader.js";

// The payment box of a paper, found by rule (#633, ADR 0113): on the demo PIs,
// and on boxes laid out the way no generator of ours lays them out. Every
// account here is made up.

/** The same pages with these pieces read from a picture by a model. */
const fromPicture = (pages: ReadPage[], ids: readonly string[]): ReadPage[] =>
  pages.map((page) => ({
    ...page,
    segments: page.segments.map((segment) =>
      ids.includes(segment.id)
        ? {
            ...segment,
            flags: [
              { flag: "model_read" as const, legibility: "clear" as const },
            ],
          }
        : segment,
    ),
  }));

describe("the payment box of the demo PIs", () => {
  it.each([
    ["pi-so-0051", "OWN"],
    ["pi-so-0063", "OWN"],
    ["pi-so-0075", "OWN"],
    ["vendor-pi-po-0061", "VENDOR"],
    ["vendor-pi-po-0061-other-account", "VENDOR"],
  ] as const)(
    "reads %s: whose paper it is, who is paid, and every bank detail as printed",
    async (name, issuer) => {
      const read = await new PdfReaderProcess({
        maxPages: 20,
        maxChars: 200_000,
        maxItemsPerPage: 5_000,
        maxStreamBytes: 8 * 1_048_576,
        maxUnpackedBytes: 32 * 1_048_576,
        maxImagePixels: 24_000_000,
        timeoutMs: 20_000,
        heapMb: 256,
      }).read(
        new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`))),
      );
      if (read.kind !== "read") throw new Error(`refused: ${read.code}`);
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      ).fields;
      const printed = (key: string) =>
        truth.find((field) => field.key === key)?.value;

      const box = new PaymentBoxReader().read(
        new TextLayerIndexer().index(read.pages),
      );

      expect(box.parties).toEqual({
        payeeName: printed("bankBeneficiary"),
        payeeIsUs: issuer === "OWN",
        madeOutToUs: issuer === "VENDOR",
        payeeFromPicture: false,
      });
      expect(new PayeeRules().suggested(box.parties)).toBe(issuer);
      // The truth of our own papers holds no IBAN, because they print none.
      for (const { key, found } of box.details) {
        const value = printed(key);
        expect(found, key).toBe(value === undefined ? "none" : "read");
        expect(box.printedValue(key)?.replaceAll(" ", ""), key).toBe(
          value?.replaceAll(" ", ""),
        );
      }
    },
    60_000,
  );
});

describe("where a box prints its values", () => {
  const ALL = {
    bankAccountNo: `read: ${ACCOUNT}`,
    swiftCode: `read: ${SWIFT}`,
    iban: "read: ZZ00DEMO00000000000001",
  };

  it("reads them beside their labels", () => {
    const box = readRows(
      [
        [8, "Beneficiary"],
        [30, "Demo Vendor Supplies Pte Ltd"],
      ],
      [
        [8, "Bank"],
        [30, "Demo Bank Supplies Branch"],
      ],
      [
        [8, "Account No."],
        [30, ACCOUNT],
      ],
      [
        [8, "SWIFT / BIC"],
        [30, SWIFT],
      ],
      [
        [8, "IBAN"],
        [30, IBAN],
      ],
    );
    expect(summaryOf(box)).toEqual(ALL);
    expect(box.parties.payeeName).toBe("Demo Vendor Supplies Pte Ltd");
  });

  it("reads them in the same piece as their labels", () => {
    const box = readRows(
      [[8, "Account name: Demo Vendor Pte Ltd"]],
      [[8, `A/C No: ${ACCOUNT}`]],
      [[8, `Swift code - ${SWIFT}`]],
      [[8, `IBAN ${IBAN}`]],
    );
    expect(summaryOf(box)).toEqual(ALL);
    expect(box.parties.payeeName).toBe("Demo Vendor Pte Ltd");
  });

  it("reads a whole box printed in one line", () => {
    const box = readRows([
      [
        8,
        `Payable to: Demo Vendor Pte Ltd, Bank: Demo Bank, A/C No: ${ACCOUNT}, SWIFT: ${SWIFT}, IBAN: ${IBAN}`,
      ],
    ]);
    expect(summaryOf(box)).toEqual(ALL);
    expect(box.parties.payeeName).toBe("Demo Vendor Pte Ltd");
  });

  it("reads them under their labels, a column for each", () => {
    const box = readRows(
      [
        [8, "Account number"],
        [40, "SWIFT code"],
        [65, "IBAN"],
      ],
      [
        [8, ACCOUNT],
        [40, SWIFT],
        [65, IBAN],
      ],
    );
    expect(summaryOf(box)).toEqual(ALL);
  });

  it("reads them in the cells of a sheet", () => {
    const rows = [
      ["PROFORMA INVOICE"],
      ["PI No", "PI-0001"],
      ["Bill to", "Spectra Demo Pte Ltd"],
      ["Part Number", "Description", "Quantity", "Unit Price", "Amount"],
      ["SYN-KB-1", "Synthetic keyboard", "10", "5.00", "50.00"],
      ["Total", "", "", "", "50.00"],
      ["Beneficiary", "Demo Vendor Supplies Pte Ltd"],
      ["Account No", ACCOUNT],
      ["SWIFT", SWIFT],
      ["IBAN", IBAN],
      ["Synthetic demo data"],
    ];
    const box = new PaymentBoxReader().read(
      new GridIndexer().index([
        {
          pageNo: 1,
          rows: rows.length,
          columns: 5,
          cells: rows.flatMap((cells, row) =>
            cells.flatMap((text, col) =>
              text === "" ? [] : [{ row, col, text, hidden: false }],
            ),
          ),
        },
      ]),
    );
    expect(summaryOf(box)).toEqual(ALL);
    expect(box.parties).toEqual({
      payeeName: "Demo Vendor Supplies Pte Ltd",
      payeeIsUs: false,
      madeOutToUs: true,
      payeeFromPicture: false,
    });
  });

  it("says where each is printed", () => {
    const [account] = readRows(
      [[8, "Bank details"]],
      [
        [8, "Account No."],
        [30, ACCOUNT],
      ],
    ).details;
    expect(account).toMatchObject({ page: 1, segmentIds: ["s3"] });
    expect(account?.box?.[0]).toBeCloseTo(0.3);
  });

  it("reads a box on a later page", () => {
    const box = new PaymentBoxReader().read(
      rulePages(
        [[[8, "PROFORMA INVOICE"]]],
        [[[8, "PAYMENT DETAILS"]], [[8, `Account No: ${ACCOUNT}`]]],
      ),
    );
    expect(box.printedValue("bankAccountNo")).toBe(ACCOUNT);
    expect(box.details[0]?.page).toBe(2);
  });
});

describe("what is not a bank detail", () => {
  it("leaves the reader's own account with the vendor out", () => {
    expect(
      summaryOf(
        readRows(
          [
            [8, "Your account no."],
            [30, "0000 0000 0009"],
          ],
          [[8, "Customer account no: 0000 0000 0008"]],
        ),
      ),
    ).toEqual(NOTHING);
  });

  it("does not take the next label's value for its own", () => {
    expect(
      summaryOf(
        readRows(
          [
            [8, "Account No."],
            [30, "PI No: 0000 0000 0007"],
          ],
          [
            [8, "Account number"],
            [40, "Telephone: 0000 0000 0006"],
          ],
        ),
      ),
    ).toEqual(NOTHING);
  });

  it("reads the word account only as a label of its own", () => {
    expect(
      readRows([[8, "Bank charges are for the buyer's account 0000 0000 0005"]])
        .details[0]?.found,
    ).toBe("none");
    expect(
      readRows([
        [8, "Account"],
        [30, ACCOUNT],
      ]).printedValue("bankAccountNo"),
    ).toBe(ACCOUNT);
  });

  it("skips text that nobody can see", () => {
    expect(
      summaryOf(
        readRows(
          [
            [8, "Account No."],
            [30, "0000 0000 0004", "hidden"],
          ],
          [[8, `SWIFT: ${SWIFT}`, "hidden"]],
        ),
      ),
    ).toEqual(NOTHING);
  });

  it("finds nothing on a paper without a box, and none on no pages", () => {
    expect(summaryOf(readRows([[8, "PROFORMA INVOICE"]]))).toEqual(NOTHING);
    expect(summaryOf(new PaymentBoxReader().read([]))).toEqual(NOTHING);
  });
});

describe("what a person must type", () => {
  it("chooses between two different accounts for nobody", () => {
    const box = readRows(
      [[8, `USD account no: ${ACCOUNT}`]],
      [[8, "Account number: 0000 0000 0002"]],
    );
    expect(box.details[0]).toMatchObject({ found: "several" });
    expect(box.printedValue("bankAccountNo")).toBeNull();
  });

  it("takes one account printed twice, in another spelling, as one", () => {
    const box = readRows(
      [[8, `Account no: ${ACCOUNT}`]],
      [[8, "Account number: 0000-0000-0001"]],
    );
    expect(summaryOf(box).bankAccountNo).toBe(`read: ${ACCOUNT}`);
  });

  it("does not count what a model read from a picture as printed", () => {
    const pages = rulePages([
      [
        [8, "Account No."],
        [30, ACCOUNT],
      ],
    ]);
    const box = new PaymentBoxReader().read(fromPicture(pages, ["s1", "s2"]));
    expect(box.details[0]).toMatchObject({
      found: "picture",
      segmentIds: ["s2"],
    });
    expect(box.printedValue("bankAccountNo")).toBeNull();
  });

  it("takes the text of the page when a picture says the same, and neither when it differs", () => {
    const rows = (inPicture: string): RuleRowSpec[] => [
      [[8, `Account No: ${ACCOUNT}`]],
      [[8, `Account No: ${inPicture}`]],
    ];
    const read = (inPicture: string) =>
      new PaymentBoxReader().read(
        fromPicture(rulePages(rows(inPicture)), ["s2"]),
      );
    expect(summaryOf(read("000000000001")).bankAccountNo).toBe(
      `read: ${ACCOUNT}`,
    );
    expect(read("0000 0000 0002").details[0]?.found).toBe("several");
  });
});

describe("whose paper it is", () => {
  it("reads a vendor's: made out to Spectra, and paid to the vendor", () => {
    const box = readRows(
      [[8, "PROFORMA INVOICE"]],
      [
        [8, "Bill to"],
        [55, "PI No: PI-0001"],
      ],
      [[8, "Spectra Demo Pte Ltd"]],
      [
        [8, "Beneficiary name"],
        [30, "Demo Vendor Pte Ltd"],
      ],
    );
    expect(box.parties).toEqual({
      payeeName: "Demo Vendor Pte Ltd",
      payeeIsUs: false,
      madeOutToUs: true,
      payeeFromPicture: false,
    });
  });

  it.each(["To:", "Buyer", "Messrs.", "Sold to", "Consignee"])(
    "knows %s as who the paper is made out to",
    (label) => {
      expect(
        readRows([
          [8, label],
          [30, "Spectra Demo Pte Ltd"],
        ]).parties.madeOutToUs,
      ).toBe(true);
    },
  );

  it("takes a name on the other side of the page only when none is nearer", () => {
    const across: RuleRowSpec = [
      [8, "Bill to"],
      [60, "Spectra Demo Pte Ltd"],
    ];
    const below: RuleRowSpec = [[8, "Demo Customer Pvt Ltd"]];
    expect(readRows(across, below).parties.madeOutToUs).toBe(false);
    expect(readRows(across).parties.madeOutToUs).toBe(true);
  });

  it("names no payee when two are printed, and does not call them ours", () => {
    const box = readRows(
      [[8, "Beneficiary: Spectra Demo Pte Ltd"]],
      [[8, "Pay to: Demo Vendor Pte Ltd"]],
    );
    expect(box.parties.payeeName).toBeNull();
    expect(box.parties.payeeIsUs).toBe(false);
  });

  it.each([
    "PI No: PI-PAYEE-001",
    "All charges outside the beneficiary's country are for the applicant",
    "Beneficiary bears no bank charges",
    "Beneficiary's country of origin applies",
    "Charges are shared with the payee",
  ])("does not take the words of %j for a payee", (sentence) => {
    const box = readRows(
      [[8, "Beneficiary: Spectra Demo Pte Ltd"]],
      [[8, sentence]],
      [[8, "SPO-0001"]],
    );
    expect(box.parties).toMatchObject({
      payeeName: "Spectra Demo Pte Ltd",
      payeeIsUs: true,
    });
  });

  it("does not take a sentence about the buyer for who the paper is made out to", () => {
    expect(
      readRows([
        [8, "The buyer pays Spectra Demo Pte Ltd by telegraphic transfer"],
      ]).parties.madeOutToUs,
    ).toBe(false);
  });

  it("reads a name after its label with no colon between them", () => {
    expect(
      readRows([[8, "1. Beneficiary Demo Vendor Pte Ltd"]]).parties.payeeName,
    ).toBe("Demo Vendor Pte Ltd");
  });

  it("keeps a payee whose name holds the word bank whole", () => {
    expect(
      readRows([
        [8, "Beneficiary: Demo Bank Supplies Pte Ltd, SWIFT: DEMOZZ00XXX"],
      ]).parties.payeeName,
    ).toBe("Demo Bank Supplies Pte Ltd");
  });

  it("does not take a box's heading for the payee's name", () => {
    expect(
      readRows(
        [[8, "BENEFICIARY DETAILS"]],
        [[8, "Beneficiary：Demo Vendor Pte Ltd"]],
      ).parties.payeeName,
    ).toBe("Demo Vendor Pte Ltd");
  });

  it("says when a model read the payee's name from a picture", () => {
    const pages = rulePages([[[8, "Beneficiary: Spectra Demo Pte Ltd"]]]);
    const { parties } = new PaymentBoxReader().read(fromPicture(pages, ["s1"]));
    expect(parties.payeeIsUs).toBe(true);
    expect(parties.payeeFromPicture).toBe(true);
  });

  it("says nothing of a paper that names nobody", () => {
    const box = readRows([[8, `Account no: ${ACCOUNT}`]]);
    expect(box.parties).toEqual({
      payeeName: null,
      payeeIsUs: false,
      madeOutToUs: false,
      payeeFromPicture: false,
    });
  });
});

it("reads a piece made of labels and spaces only in the time of a page of text", () => {
  const labels = "beneficiary account no ".repeat(8_000);
  const spaces = `beneficiary${" ".repeat(150_000)}x`;
  const started = performance.now();
  readRows([[8, labels]], [[8, spaces]]);
  expect(performance.now() - started).toBeLessThan(2_000);
});

it("reads five thousand accounts right under each other in the time of a few pages", () => {
  const rows = Array.from({ length: 5_000 }, (_, at): RuleRowSpec => [
    [8, `x A/C No: ${String(at).padStart(12, "0")}`],
  ]);
  const started = performance.now();
  expect(readRows(...rows).details[0]?.found).toBe("several");
  expect(performance.now() - started).toBeLessThan(4_000);
});

describe("a page made to keep the server busy", () => {
  const inOneRow = (count: number, text: string): RuleRowSpec =>
    Array.from({ length: count }, (_, at) => [at % 100, text] as const);

  it("is left to a person when a row has more pieces than any paper", () => {
    const started = performance.now();
    const box = readRows(
      [[8, `Account No: ${ACCOUNT}`]],
      inOneRow(20_000, "SWIFT"),
    );
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(box.details).toEqual(
      BANK_DETAIL_KEYS.map((key) => ({
        key,
        found: "unclear",
        page: null,
        box: null,
        segmentIds: [],
      })),
    );
    expect(box.parties).toEqual({
      payeeName: null,
      payeeIsUs: false,
      madeOutToUs: false,
      payeeFromPicture: false,
    });
  });

  it("is read when every letter of a line is a piece of its own", () => {
    const box = readRows(inOneRow(200, "a"), [[8, `Account No: ${ACCOUNT}`]]);
    expect(box.printedValue("bankAccountNo")).toBe(ACCOUNT);
  });
});

it("shows no number when it is printed or serialised", () => {
  const box = readRows([[8, `Account no: ${ACCOUNT}, SWIFT: ${SWIFT}`]]);
  expect(box.printedValue("bankAccountNo")).toBe(ACCOUNT);
  for (const text of [JSON.stringify(box), inspect(box, { depth: 9 })]) {
    expect(text).not.toContain("0000");
    expect(text).not.toContain("DEMOZZ");
  }
});
