import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PayeeIssuer } from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import {
  DEMO_DIRECTORY,
  readTruth,
} from "../../../../../test/support/oracle-answer.js";
import {
  judge,
  piReading,
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import {
  DEMO_FILES,
  DEMO_REFERENCE_DATE,
  renderDemoFile,
} from "../../../../../../../packages/synthetic-documents/src/demo.js";
import {
  PdfReaderProcess,
  type ReaderSettings,
} from "../../reader/pdf-reader-process.js";
import type { IndexedPage } from "../text-layer.js";
import { TextLayerIndexer } from "../text-layer-indexer.js";
import { piExtractionCall } from "./pi-prompt.js";
import { PoPromptRenderer } from "./po-prompt.js";
import { PI_VOCABULARY } from "./pi-rule-words.js";

// The Mock AI's rules for a proforma invoice (A-2, ADR 0096), tried on the demo files, on
// five made in the test from orders no demo file uses, and on pages laid out
// the way no generator of ours lays them out. The rules were written from what
// such papers do, never from these files.

const SETTINGS: ReaderSettings = {
  maxPages: 20,
  maxChars: 200_000,
  maxItemsPerPage: 5_000,
  maxStreamBytes: 8 * 1_048_576,
  maxUnpackedBytes: 32 * 1_048_576,
  maxImagePixels: 24_000_000,
  timeoutMs: 20_000,
  heapMb: 256,
};

/** Printed in the demo files and in their truth, and never a field (ADR 0096 decision 10). */
const NOT_READ_BY_DESIGN: readonly string[] = [
  "bankBeneficiary",
  "bankName",
  "bankAccountNo",
  "swiftCode",
  "iban",
];
/** The proforma invoices among the demo files, and whose paper each is. */
const DEMO_PIS = [
  ["pi-so-0051", "OWN"],
  ["pi-so-0063", "OWN"],
  ["pi-so-0075", "OWN"],
  ["vendor-pi-po-0061", "VENDOR"],
  ["vendor-pi-po-0061-other-account", "VENDOR"],
] as const;
const REQUIRED = [
  "piNumber",
  "poNumber",
  "currency",
  "lines.partNumber",
  "lines.quantity",
  "lines.unitPrice",
  "total",
  "amountDue",
  "balanceDue",
];

async function pagesFrom(bytes: Uint8Array): Promise<IndexedPage[]> {
  const result = await new PdfReaderProcess(SETTINGS).read(bytes);
  if (result.kind !== "read") {
    throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
  }
  return new TextLayerIndexer().index(result.pages);
}

function printedOf(
  fields: readonly { id: string; key: string; value: string }[],
): Record<string, string> {
  return Object.fromEntries(
    fields
      .filter((f) => !NOT_READ_BY_DESIGN.includes(f.key))
      .map((f) => [f.id, f.value]),
  );
}

const requiredIds = (printed: Readonly<Record<string, string>>): string[] =>
  Object.keys(printed).filter((id) =>
    REQUIRED.includes(id.replace(/\[\d+\]$/, "")),
  );

function expectReadRight(
  name: string,
  pages: IndexedPage[],
  fields: readonly { id: string; key: string; value: string }[],
  issuer?: PayeeIssuer,
): void {
  const printed = printedOf(fields);
  const { outcome } = piReading(pages, issuer);
  const result = judge(outcome, printed);
  expect(result.wrongAtNinety, name).toEqual([]);
  expect(result.invented, name).toEqual([]);
  expect(result.missed, name).toEqual([]);
  for (const id of requiredIds(printed)) {
    expect(
      outcome.fields.find((f) => f.id === id)?.confidence,
      `${name} ${id}`,
    ).toBeGreaterThanOrEqual(0.9);
  }
  // A name under "Bill to" is read with no label of its own, so it is probable (0.8) unless it ends like a company.
  expect(
    outcome.fields.find((f) => f.id === "customerName")?.confidence,
    `${name} customerName`,
  ).toBeGreaterThanOrEqual(0.8);
  expect(outcome.warnings, name).toEqual([]);
}

describe("the PI rule reader on the demo PIs", () => {
  it.each(DEMO_PIS)(
    "reads %s: every printed field of the set right, and no bank detail read",
    async (name, issuer) => {
      const pages = await pagesFrom(
        new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`))),
      );
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      );
      expectReadRight(name, pages, truth.fields, issuer);
      const { outcome } = piReading(pages, issuer);
      for (const field of outcome.fields) {
        expect(field.value ?? "", field.id).not.toContain("0000 0000");
        expect(field.value ?? "", field.id).not.toContain("DEMOZZ");
      }
    },
    60_000,
  );
});

describe("the PI rule reader on five PIs made here from orders no demo file uses", () => {
  const dataset = createSyntheticDataset({
    referenceDate: DEMO_REFERENCE_DATE,
  });
  const used = new Set(DEMO_FILES.map((file) => file.orderNo));
  const orders = [...dataset.orders]
    .filter((o) => !used.has(o.header.no))
    .sort((a, b) => a.header.no.localeCompare(b.header.no))
    .slice(0, 5);

  it("has five orders to make them from", () => {
    expect(orders).toHaveLength(5);
  });

  it.each([0, 1, 2, 3, 4])(
    "reads the pi of the order at place %i",
    async (at) => {
      const order = orders[at];
      if (order === undefined) throw new Error("no order");
      const { pdf, truth } = await renderDemoFile(
        {
          stem: `pi-${order.header.no}`,
          orderNo: order.header.no,
          kind: "PROFORMA_INVOICE",
          scanned: false,
          purpose: "A paper made in a test.",
        },
        dataset,
      );
      expectReadRight(order.header.no, await pagesFrom(pdf), truth.fields);
    },
    60_000,
  );
});

const rows = (...r: RuleRowSpec[]): RuleRowSpec[] => r;

/** A proforma invoice laid out as no generator of ours lays it out: other labels, a subtotal and tax, a deposit with its percentage. */
const HAND_MADE = rows(
  [
    [6, "PI No.: PI-2026-88"],
    [60, "Date of issue: 2026-11-09"],
  ],
  [[6, "Your PO No.: LH-2026-0457"]],
  [[60, "Offer valid until: 2026-12-09"]],
  [[6, "Bill To"]],
  [[6, "Larkspur Hardware Sdn Bhd"]],
  [[6, "Lot 9, Jalan Foxglove 14"]],
  [[6, "Shah Mirela 40000"]],
  [
    [6, "Item"],
    [14, "Part number"],
    [32, "Description"],
    [60, "Qty"],
    [70, "Unit price"],
    [84, "Amount"],
  ],
  [
    [6, "1"],
    [14, "LH-HX-4421"],
    [32, "Cordless drill driver"],
    [60, "25"],
    [70, "10.00"],
    [84, "250.00"],
  ],
  [
    [60, "Subtotal"],
    [84, "250.00"],
  ],
  [
    [60, "GST (9%)"],
    [84, "22.50"],
  ],
  [
    [60, "Total (USD)"],
    [84, "272.50"],
  ],
  [
    [60, "Deposit (30%)"],
    [84, "81.75"],
  ],
  [
    [60, "Balance"],
    [84, "190.75"],
  ],
  [[6, "Beneficiary"]],
  [[6, "Account No."]],
  [[6, "0000 1111 2222"]],
);

describe("the PI rule reader on a page laid out by hand", () => {
  const { outcome } = piReading(rulePages(HAND_MADE));
  const valueOf = (id: string) =>
    outcome.fields.find((f) => f.id === id)?.value;

  it("reads the labels it has never been shown a file of", () => {
    expect(valueOf("piNumber")).toBe("PI-2026-88");
    expect(valueOf("piDate")).toBe("2026-11-09");
    expect(valueOf("validUntil")).toBe("2026-12-09");
    expect(valueOf("poNumber")).toBe("LH-2026-0457");
    expect(valueOf("customerName")).toBe("Larkspur Hardware Sdn Bhd");
    expect(valueOf("subtotal")).toBe("250.00");
    expect(valueOf("tax")).toBe("22.50");
    expect(valueOf("total")).toBe("272.50");
    expect(valueOf("amountDue")).toBe("81.75");
    expect(valueOf("balanceDue")).toBe("190.75");
  });

  it("keeps the customer's name out of its bill-to address, and gives the address its own rows", () => {
    expect(valueOf("billTo")).toBe(
      "Lot 9, Jalan Foxglove 14, Shah Mirela 40000",
    );
  });

  it("reads no account number as a field: the bank's caption owns what stands under it (S16)", () => {
    expect(outcome.fields.some((f) => f.value === "0000 1111 2222")).toBe(
      false,
    );
    expect(outcome.fields.some((f) => f.printed?.includes("0000 1111"))).toBe(
      false,
    );
  });
});

describe("the PI rule reader on a sheet with one entry a row", () => {
  /** The label in one column and its value in the next, so every value shares one left edge. */
  const entries = (...after: RuleRowSpec[]) =>
    rows(
      [[6, "PROFORMA INVOICE"]],
      [
        [6, "PI No"],
        [30, "PI-2026-91"],
      ],
      [
        [6, "Bill to"],
        [30, "Larkspur Hardware Sdn Bhd"],
      ],
      [[30, "Lot 9, Jalan Foxglove 14"]],
      ...after,
      [
        [6, "Item"],
        [30, "Description"],
        [60, "Qty"],
        [70, "Unit price"],
        [84, "Amount"],
      ],
      [
        [6, "LH-HX-4421"],
        [30, "Cordless drill driver"],
        [60, "25"],
        [70, "10.00"],
        [84, "250.00"],
      ],
    );
  const read = (...after: RuleRowSpec[]) => {
    const { outcome } = piReading(rulePages(entries(...after)));
    return (id: string) => outcome.fields.find((f) => f.id === id)?.value;
  };

  it("ends an address where the next entry starts", () => {
    const valueOf = read(
      [
        [6, "Ship to"],
        [30, "Spectra Demo Pte Ltd"],
      ],
      [
        [6, "Currency"],
        [30, "USD"],
      ],
    );
    expect(valueOf("customerName")).toBe("Larkspur Hardware Sdn Bhd");
    expect(valueOf("billTo")).toBe("Lot 9, Jalan Foxglove 14");
    expect(valueOf("shipTo")).toBe("Spectra Demo Pte Ltd");
    expect(valueOf("currency")).toBe("USD");
  });

  it("ends it at an entry whose label no list knows", () => {
    const valueOf = read([
      [6, "Our buyer's desk"],
      [30, "Second floor"],
    ]);
    expect(valueOf("billTo")).toBe("Lot 9, Jalan Foxglove 14");
  });

  it("goes on below an address that starts in its label's own piece", () => {
    const { outcome } = piReading(
      rulePages(
        rows(
          [[6, "PROFORMA INVOICE"]],
          [[6, "PI No: PI-2026-91"]],
          [[6, "Bill to: Larkspur Hardware Sdn Bhd"]],
          [[6, "Lot 9, Jalan Foxglove 14"]],
          [
            [6, "Item"],
            [30, "Description"],
            [60, "Qty"],
            [70, "Unit price"],
            [84, "Amount"],
          ],
          [
            [6, "LH-HX-4421"],
            [30, "Cordless drill driver"],
            [60, "25"],
            [70, "10.00"],
            [84, "250.00"],
          ],
        ),
      ),
    );
    const valueOf = (id: string) =>
      outcome.fields.find((f) => f.id === id)?.value;
    expect(valueOf("customerName")).toBe("Larkspur Hardware Sdn Bhd");
    expect(valueOf("billTo")).toBe("Lot 9, Jalan Foxglove 14");
  });
});

/** A table of one line, to end a page's head. */
const LINES = rows(
  [
    [6, "Item"],
    [30, "Description"],
    [60, "Qty"],
    [70, "Unit price"],
    [84, "Amount"],
  ],
  [
    [6, "DV-CB-10"],
    [30, "Patch cable 1 m"],
    [60, "10"],
    [70, "5.00"],
    [84, "50.00"],
  ],
);

describe("the PI rule reader on a paper that a vendor made out to Spectra (#633)", () => {
  const US = "Spectra Demo Pte Ltd";
  /** A paper with this head: the customer and the address that were read. */
  const read = (...head: RuleRowSpec[]) => {
    const pages = rulePages([...head, ...LINES]);
    const { answer, outcome } = piReading(pages, "VENDOR");
    const of = (id: string) => {
      const field = outcome.fields.find((f) => f.id === id);
      return field === undefined ? null : [field.value, field.confidence];
    };
    return {
      customer: of("customerName"),
      billTo: of("billTo"),
      nameStandsIn: answer.header.customerName?.at,
    };
  };

  it.each<[string, RuleRowSpec[], string]>([
    [
      "in a block of its own",
      rows([[6, "Bill to"]], [[6, US]], [[6, "18 Demo Quay, #00-00"]]),
      "18 Demo Quay, #00-00",
    ],
    ["alone under its label", rows([[6, "Bill to"]], [[6, US]]), US],
    [
      "beside its label",
      rows([
        [6, "Bill to"],
        [30, US],
      ]),
      US,
    ],
  ])(
    "names Spectra as the customer when it is billed %s, for a person to confirm",
    (_where, block, address) => {
      const { customer, billTo } = read(
        [[6, "Demo Vendor Ltd"]],
        [[60, "PROFORMA INVOICE"]],
        ...block,
      );
      // Under 0.9 a person confirms it: beside a bill-to of ours the seller can stand.
      expect(customer).toEqual([US, 0.8]);
      expect(billTo?.[0]).toBe(address);
    },
  );

  it("names Spectra after a customer label too, unless somebody else is billed", () => {
    const vendor: RuleRowSpec = [[6, "Demo Vendor Ltd"]];
    const us: RuleRowSpec = [[6, `Customer: ${US}`]];
    expect(read(vendor, us).customer).toEqual([US, 0.8]);
    const below = read(
      vendor,
      [[6, "Customer"]],
      [[6, US]],
      [[6, "18 Demo Quay"]],
    );
    expect(below.customer).toEqual([US, 0.8]);
    // The name is shown on the page without the address under it.
    expect(below.nameStandsIn).toHaveLength(1);
    const other = read(
      vendor,
      us,
      [[6, "Bill to"]],
      [[6, "Larkspur Hardware Sdn Bhd"]],
      [[6, "Lot 9"]],
    );
    expect(other.customer?.[0]).toBe("Larkspur Hardware Sdn Bhd");
  });

  it("never names Spectra on a paper of our own, whose head names it first", () => {
    const head = rows([[6, US]], [[60, "PROFORMA INVOICE"]]);
    const seller = rows([[60, US]], [[60, "18 Demo Quay, #00-00"]]);
    for (const label of ["Bill to", "Customer"]) {
      const { customer } = read(...head, [[60, label]], ...seller);
      expect(customer, label).toEqual([null, 0]);
    }
  });

  it("takes our name at the top of the next page for no head of ours", () => {
    const pages = rulePages(
      [[[6, "Demo Vendor Ltd"]], [[6, "Bill to"]], [[6, US]], ...LINES],
      [[[6, US]], [[6, "Page 2 of 2"]]],
    );
    const { outcome } = piReading(pages, "VENDOR");
    expect(outcome.fields.find((f) => f.id === "customerName")?.value).toBe(US);
  });

  it("takes no number after a customer label for a name", () => {
    const { customer } = read(
      [[6, "PROFORMA INVOICE"]],
      [[6, "Customer: 4471"]],
    );
    expect(customer).toEqual([null, 0]);
  });

  it("knows our head on the page before as well", () => {
    const pages = rulePages(
      [[[6, US]]],
      [[[6, "Bill to"]], [[6, US]], ...LINES],
    );
    const { outcome } = piReading(pages);
    expect(
      outcome.fields.find((f) => f.id === "customerName")?.value,
    ).toBeNull();
  });
});

describe("the first line under Bill to, on a PI", () => {
  const read = (...block: string[]) => {
    const { outcome } = piReading(
      rulePages(
        rows(
          [[6, "PROFORMA INVOICE"]],
          [[6, "Bill to"]],
          ...block.map((line): RuleRowSpec => [[6, line]]),
          ...LINES,
        ),
      ),
    );
    return (id: string) => {
      const field = outcome.fields.find((f) => f.id === id);
      return [field?.value, field?.confidence];
    };
  };

  it("is the customer's name, and only probably where it does not end like a company", () => {
    const company = read("Larkspur Hardware Sdn Bhd", "Lot 9");
    expect(company("customerName")).toEqual([
      "Larkspur Hardware Sdn Bhd",
      0.95,
    ]);
    const plain = read("Larkspur Hardware", "Lot 9");
    expect(plain("customerName")).toEqual(["Larkspur Hardware", 0.8]);
    expect(plain("billTo")[0]).toBe("Lot 9");
  });

  it.each([
    ["a street", "9 Foxglove Quay"],
    ["no word", "c/o"],
  ])("is no name when it is %s, and stays in the address", (_what, line) => {
    const valueOf = read(line, "Shah Mirela 40000");
    expect(valueOf("customerName")).toEqual([null, 0]);
    expect(valueOf("billTo")[0]).toBe(`${line}, Shah Mirela 40000`);
  });
});

/** A PI in plain wording of a kind no word list was written from: an order reference, "Amount due now", and a bare "Terms". */
const PLAIN_WORDING = rows(
  [
    [7, "Spectra Demo Pte Ltd"],
    [53, "PROFORMA INVOICE"],
  ],
  [
    [53, "Proforma no."],
    [69, "PF-2026-1187"],
  ],
  [
    [53, "Your order ref."],
    [69, "KB-PO-3342"],
  ],
  [
    [53, "Terms"],
    [69, "50% deposit with order, balance before shipment"],
  ],
  [
    [53, "Delivery terms"],
    [69, "CIF Jebel Ali"],
  ],
  [
    [10, "No."],
    [16, "Part number"],
    [30, "Description"],
    [61, "Qty"],
    [68, "Unit price (USD)"],
    [82, "Amount (USD)"],
  ],
  [
    [10, "1"],
    [16, "AU-MS-3301"],
    [30, "Aurelio wireless mouse M30"],
    [61, "60"],
    [71, "11.40"],
    [85, "684.00"],
  ],
  [
    [57, "Subtotal"],
    [86, "684.00"],
  ],
  [
    [57, "Total (USD)"],
    [86, "2690.00"],
  ],
  [
    [57, "Amount due now"],
    [86, "1000.00"],
  ],
  [
    [57, "Balance before shipment"],
    [86, "1690.00"],
  ],
);

describe("the PI rule reader on plain wording (#652)", () => {
  const valueIn = (spec: RuleRowSpec[], id: string) =>
    piReading(rulePages(spec)).outcome.fields.find((f) => f.id === id)?.value;

  it.each(["Your order ref.", "Order ref."])(
    "reads the PO number after %s",
    (label) => {
      const spec = PLAIN_WORDING.map((row) =>
        row[0]?.[1] === "Your order ref."
          ? ([[53, label], row[1]] as unknown as RuleRowSpec)
          : row,
      );
      expect(valueIn(spec, "poNumber")).toBe("KB-PO-3342");
    },
  );

  it("reads the amount due now, and the balance on the next row stays the balance", () => {
    expect(valueIn(PLAIN_WORDING, "amountDue")).toBe("1000.00");
    expect(valueIn(PLAIN_WORDING, "balanceDue")).toBe("1690.00");
    expect(valueIn(PLAIN_WORDING, "total")).toBe("2690.00");
  });

  it("reads the payment terms after a bare Terms, and Delivery terms stay the Incoterms", () => {
    expect(valueIn(PLAIN_WORDING, "paymentTerms")).toBe(
      "50% deposit with order, balance before shipment",
    );
    expect(valueIn(PLAIN_WORDING, "incoterms")).toBe("CIF Jebel Ali");
  });
});

describe("the PI rule reader on a table headed Item beside Ref (#652)", () => {
  const spec = rows(
    ...PLAIN_WORDING.slice(0, 5),
    [
      [10, "Ref"],
      [16, "Part number"],
      [30, "Item"],
      [61, "Qty"],
      [68, "Unit price (USD)"],
      [82, "Amount (USD)"],
    ],
    [
      [10, "1"],
      [16, "AU-MS-3301"],
      [30, "Aurelio wireless mouse,"],
      [61, "60"],
      [71, "11.40"],
      [85, "684.00"],
    ],
    [[30, "M30 black"]],
    [
      [10, "2"],
      [16, "AU-KB-2210"],
      [30, "Aurelio keyboard K20"],
      [61, "40"],
      [71, "25.00"],
      [85, "1000.00"],
    ],
    [
      [57, "Total (USD)"],
      [86, "1684.00"],
    ],
  );
  const valueOf = (id: string) =>
    piReading(rulePages(spec)).outcome.fields.find((f) => f.id === id)?.value;

  it("reads Item as the description, joins its wrapped row, and reads the line after it", () => {
    expect(valueOf("lines.description[0]")).toBe(
      "Aurelio wireless mouse, M30 black",
    );
    expect(valueOf("lines.partNumber[1]")).toBe("AU-KB-2210");
    expect(valueOf("lines.amount[1]")).toBe("1000.00");
  });
});

describe("the PI's due amounts on the made PIs", () => {
  const dataset = createSyntheticDataset({
    referenceDate: DEMO_REFERENCE_DATE,
  });
  const used = new Set(DEMO_FILES.map((file) => file.orderNo));
  const lowest = [...dataset.orders]
    .filter((o) => !used.has(o.header.no))
    .sort((a, b) => a.header.no.localeCompare(b.header.no))
    .slice(0, 5);

  it("includes a PI with a prepayment and one with none, and a PI with none has no due field", async () => {
    const hasDue: boolean[] = [];
    for (const order of lowest) {
      const { pdf, truth } = await renderDemoFile(
        {
          stem: `pi-${order.header.no}`,
          orderNo: order.header.no,
          kind: "PROFORMA_INVOICE",
          scanned: false,
          purpose: "A PI made in a test.",
        },
        dataset,
      );
      const printedDue = truth.fields.some((f) => f.key === "amountDue");
      hasDue.push(printedDue);
      const { outcome } = piReading(await pagesFrom(pdf));
      expect(
        outcome.fields.some((f) => f.key === "amountDue"),
        order.header.no,
      ).toBe(printedDue);
    }
    expect(hasDue).toContain(true);
    expect(hasDue).toContain(false);
  }, 120_000);
});

describe("the PI's payment box (S16)", () => {
  it.each(DEMO_PIS)(
    "gives no field for the bank details of %s, and no field holds its account number, SWIFT code or IBAN",
    async (name) => {
      const pages = await pagesFrom(
        new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`))),
      );
      const { outcome } = piReading(pages);
      for (const field of outcome.fields) {
        for (const text of [field.value, field.printed, field.claimed]) {
          expect(text ?? "", field.id).not.toContain("0000 0000");
          expect(text ?? "", field.id).not.toContain("DEMOZZ00");
          expect(text ?? "", field.id).not.toContain("ZZ00");
          expect(text ?? "", field.id).not.toContain("Demo Bank");
        }
        expect(field.key.toLowerCase(), field.id).not.toContain("bank");
        expect(field.key.toLowerCase(), field.id).not.toContain("swift");
      }
    },
    60_000,
  );
});

describe("the PI vocabulary", () => {
  const targetOf = (label: string) =>
    PI_VOCABULARY.labelRows.find((row) => row.labels.includes(label))?.target;

  it.each([
    ["pi number", "piNumber"],
    ["pi no", "piNumber"],
    ["proforma invoice number", "piNumber"],
    ["proforma invoice no", "piNumber"],
    ["proforma no", "piNumber"],
    ["proforma #", "piNumber"],
    ["invoice no", "piNumber"],
    ["pi date", "piDate"],
    ["proforma date", "piDate"],
    ["date of issue", "piDate"],
    ["issue date", "piDate"],
    ["valid until", "validUntil"],
    ["valid till", "validUntil"],
    ["validity", "validUntil"],
    ["offer valid until", "validUntil"],
    ["expiry date", "validUntil"],
    ["due now", "amountDue"],
    ["deposit", "amountDue"],
    ["advance payment", "amountDue"],
    ["amount payable now", "amountDue"],
    ["balance", "balanceDue"],
    ["balance due", "balanceDue"],
    ["balance before shipment", "balanceDue"],
    ["balance payable", "balanceDue"],
    ["your po", "poNumber"],
    ["customer po", "poNumber"],
    ["your reference", "poNumber"],
    ["your ref", "poNumber"],
    ["your order ref", "poNumber"],
    ["amount due now", "amountDue"],
    ["terms", "paymentTerms"],
    ["delivery terms", "incoterms"],
    ["po number", "poNumber"],
    ["bill to", "billTo"],
    ["total", "total"],
  ])("labels %s as %s", (label, target) => {
    expect(targetOf(label)).toBe(target);
  });

  it.each([
    "payment details",
    "beneficiary",
    "bank",
    "bank name",
    "account number",
    "account no",
    "swift code",
    "swift",
    "iban",
  ])("knows %s as a caption of the payment box, never a field", (caption) => {
    expect(PI_VOCABULARY.captions).toContain(caption);
    expect(targetOf(caption)).toBeUndefined();
  });

  it("holds no label of a key a PI does not have, and takes balance due from the total", () => {
    const targets = PI_VOCABULARY.labelRows.map((row) => row.target);
    for (const left of [
      "customerNumber",
      "poDate",
      "requiredDate",
      "buyerContact",
    ]) {
      expect(targets).not.toContain(left);
    }
    const total = PI_VOCABULARY.labelRows.find((row) => row.target === "total");
    expect(total?.labels).not.toContain("balance due");
  });

  it("reads 30 lines at most, and a due amount ends the table", () => {
    expect(PI_VOCABULARY.maxLines).toBe(30);
    expect(PI_VOCABULARY.tableEndTargets).toEqual(
      expect.arrayContaining(["amountDue", "balanceDue"]),
    );
  });
});

describe("the payment box in the page text a model is sent (ADR 0113)", () => {
  // Nothing is cut from the page, so a model reads the box and the server keeps
  // real pages from every model instead (document-destination.test.ts).
  // Whoever adds a filter for the box changes this test on purpose.
  it("holds the demo PI's SWIFT code in the document text of its field call, and never as a field", async () => {
    const pages = await pagesFrom(
      new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, "pi-so-0051.pdf"))),
    );
    const shown = new PoPromptRenderer().render(pages);
    if (!shown.ok) throw new Error("not rendered");
    const call = piExtractionCall(shown.text);
    expect(call.documents[0]?.text).toContain("DEMOZZ00");
    expect(call.instructions).not.toContain("DEMOZZ00");
    const { outcome } = piReading(pages);
    expect(outcome.fields.some((f) => f.value?.includes("DEMOZZ00"))).toBe(
      false,
    );
  }, 60_000);
});
