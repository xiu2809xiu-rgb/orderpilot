import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import {
  DEMO_DIRECTORY,
  readTruth,
} from "../../../../../test/support/oracle-answer.js";
import {
  judge,
  invoiceReading,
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
import { INVOICE_VOCABULARY } from "./invoice-rule-words.js";

// The Mock AI's rules for an invoice (A-2, ADR 0096), tried on the demo files, on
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
const NOT_READ_BY_DESIGN: readonly string[] = [];
const REQUIRED = [
  "invoiceNumber",
  "poNumber",
  "currency",
  "lines.partNumber",
  "lines.quantity",
  "lines.unitPrice",
  "total",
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
): void {
  const printed = printedOf(fields);
  const { outcome } = invoiceReading(pages);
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

describe("the invoice rule reader on the demo invoice", () => {
  it.each(["invoice-so-0001"])(
    "reads %s: every printed field of the set right, and no bank detail read",
    async (name) => {
      const pages = await pagesFrom(
        new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`))),
      );
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      );
      expectReadRight(name, pages, truth.fields);
      const { outcome } = invoiceReading(pages);
      for (const field of outcome.fields) {
        expect(field.value ?? "", field.id).not.toContain("0000 0000");
        expect(field.value ?? "", field.id).not.toContain("DEMOZZ");
      }
    },
    60_000,
  );
});

describe("the invoice rule reader on five invoices made here from orders no demo file uses", () => {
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
    "reads the invoice of the order at place %i",
    async (at) => {
      const order = orders[at];
      if (order === undefined) throw new Error("no order");
      const { pdf, truth } = await renderDemoFile(
        {
          stem: `invoice-${order.header.no}`,
          orderNo: order.header.no,
          kind: "SALES_INVOICE",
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

/** An invoice laid out as no generator of ours lays it out: other labels, an invoice number with its own words. */
const HAND_MADE = rows(
  [
    [6, "Tax Invoice No.: INV-2026-5"],
    [60, "Date of invoice: 2026-11-09"],
  ],
  [[6, "Your Ref: LH-2026-0457"]],
  [[60, "Payment due by: 2026-12-09"]],
  [[6, "Bill To"]],
  [[6, "Larkspur Hardware Sdn Bhd"]],
  [[6, "Lot 9, Jalan Foxglove 14"]],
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
    [60, "Total (USD)"],
    [84, "250.00"],
  ],
);

describe("the invoice rule reader on a page laid out by hand", () => {
  const { outcome } = invoiceReading(rulePages(HAND_MADE));
  const valueOf = (id: string) =>
    outcome.fields.find((f) => f.id === id)?.value;

  it("reads the labels it has never been shown a file of", () => {
    expect(valueOf("invoiceNumber")).toBe("INV-2026-5");
    expect(valueOf("invoiceDate")).toBe("2026-11-09");
    expect(valueOf("dueDate")).toBe("2026-12-09");
    expect(valueOf("poNumber")).toBe("LH-2026-0457");
    expect(valueOf("customerName")).toBe("Larkspur Hardware Sdn Bhd");
    expect(valueOf("total")).toBe("250.00");
  });

  it("reads a due date as the invoice's own, never as a required date, and no amount due", () => {
    expect(outcome.fields.some((f) => f.key === "amountDue")).toBe(false);
  });
});

describe("the invoice rule reader on an invoice made out to Spectra (#633)", () => {
  it("names Spectra as the customer and keeps the note, because a vendor's invoice has no type of its own", () => {
    const { outcome } = invoiceReading(
      rulePages(
        rows(
          [[6, "Demo Vendor Ltd"]],
          [[6, "Invoice No.: DV-INV-1"]],
          [[6, "Bill to"]],
          [[6, "Spectra Demo Pte Ltd"]],
          [[6, "18 Demo Quay, #00-00"]],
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
        ),
      ),
    );
    const customer = outcome.fields.find((f) => f.id === "customerName");
    expect(customer).toMatchObject({
      value: "Spectra Demo Pte Ltd",
      confidence: 0.5,
    });
    expect(customer?.reasons).toContain("customer_is_supplier");
  });
});

/** An invoice in plain wording of a kind no word list was written from: a bare "Terms" and a column headed "Item" beside its own "Ref" column. */
const PLAIN_WORDING = rows(
  [
    [7, "Spectra Demo Pte Ltd"],
    [53, "INVOICE"],
  ],
  [
    [53, "Invoice no."],
    [69, "HL-INV-88213"],
  ],
  [
    [53, "Customer PO"],
    [69, "HL-PO-5120"],
  ],
  [
    [53, "Terms"],
    [69, "Net 30 days from invoice date"],
  ],
  [
    [53, "Delivery terms"],
    [69, "FOB Singapore"],
  ],
  [
    [10, "Ref"],
    [16, "Part number"],
    [30, "Item"],
    [61, "Qty"],
    [68, "Price (USD)"],
    [82, "Line total"],
  ],
  [
    [10, "1"],
    [16, "NV-SW-1180"],
    [30, "Network switch 8-port gigabit,"],
    [61, "30"],
    [71, "18.60"],
    [85, "558.00"],
  ],
  [[30, "unmanaged"]],
  [
    [10, "2"],
    [16, "NV-AP-4400"],
    [30, "Wi-Fi 6 access point, ceiling"],
    [61, "12"],
    [71, "72.50"],
    [85, "870.00"],
  ],
  [[30, "mount"]],
  [
    [10, "3"],
    [16, "CB-C6-0500"],
    [30, "Cat6 patch cable 5 m, grey"],
    [61, "200"],
    [72, "1.35"],
    [85, "270.00"],
  ],
  [
    [57, "Subtotal"],
    [86, "1,698.00"],
  ],
  [
    [57, "Total (USD)"],
    [86, "1,698.00"],
  ],
);

describe("the invoice rule reader on plain wording (#652)", () => {
  const { outcome } = invoiceReading(rulePages(PLAIN_WORDING));
  const valueOf = (id: string) =>
    outcome.fields.find((f) => f.id === id)?.value;

  it("reads the payment terms after a bare Terms, and Delivery terms stay the Incoterms", () => {
    expect(valueOf("paymentTerms")).toBe("Net 30 days from invoice date");
    expect(valueOf("incoterms")).toBe("FOB Singapore");
  });

  it("keeps Terms of delivery the Incoterms: the longer label wins over a bare Terms", () => {
    const spec = PLAIN_WORDING.map((row) =>
      row[0]?.[1] === "Delivery terms"
        ? ([[53, "Terms of delivery"], row[1]] as unknown as RuleRowSpec)
        : row,
    );
    const read = invoiceReading(rulePages(spec)).outcome;
    const valueOf2 = (id: string) =>
      read.fields.find((f) => f.id === id)?.value;
    expect(valueOf2("incoterms")).toBe("FOB Singapore");
    expect(valueOf2("paymentTerms")).toBe("Net 30 days from invoice date");
  });

  it("reads Item as the description beside a column of line numbers, joins a wrapped description, and reads the lines after it", () => {
    expect(valueOf("lines.description[0]")).toBe(
      "Network switch 8-port gigabit, unmanaged",
    );
    expect(valueOf("lines.partNumber[1]")).toBe("NV-AP-4400");
    expect(valueOf("lines.description[1]")).toBe(
      "Wi-Fi 6 access point, ceiling mount",
    );
    expect(valueOf("lines.quantity[2]")).toBe("200");
    expect(valueOf("lines.amount[2]")).toBe("270.00");
  });

  it("keeps a table whose only number column is Item reading it as the line number", () => {
    const only = rows(
      ...PLAIN_WORDING.slice(0, 5),
      [
        [10, "Item"],
        [16, "Part number"],
        [61, "Qty"],
        [68, "Price (USD)"],
        [82, "Line total"],
      ],
      [
        [10, "1"],
        [16, "NV-SW-1180"],
        [61, "30"],
        [71, "18.60"],
        [85, "558.00"],
      ],
      [
        [57, "Total (USD)"],
        [86, "558.00"],
      ],
    );
    const read = invoiceReading(rulePages(only)).outcome;
    expect(read.fields.find((f) => f.id === "lines.partNumber[0]")?.value).toBe(
      "NV-SW-1180",
    );
    expect(
      read.fields.find((f) => f.id === "lines.description[0]")?.value ?? null,
    ).toBeNull();
  });

  it("reads the prose under a lone Terms caption only as a probable, uncertain field for a person to confirm", () => {
    const footer = rows(
      ...PLAIN_WORDING.slice(0, 3),
      ...PLAIN_WORDING.slice(4),
      [[6, "Terms"]],
      [[6, "Goods remain the property of the seller."]],
    );
    const field = invoiceReading(rulePages(footer)).outcome.fields.find(
      (f) => f.id === "paymentTerms",
    );
    expect(field?.certainty).toBe("probable");
    expect(field?.uncertain).toBe(true);
    expect(field?.confidence).toBe(0.8);
  });

  it("never reads a Terms & Conditions heading as the payment terms", () => {
    const footer = rows(
      ...PLAIN_WORDING.slice(0, 3),
      ...PLAIN_WORDING.slice(4),
      [[6, "Terms & Conditions"]],
      [[6, "Goods remain the property of the seller until paid."]],
    );
    const read = invoiceReading(rulePages(footer)).outcome;
    expect(
      read.fields.find((f) => f.id === "paymentTerms")?.value ?? null,
    ).toBeNull();
  });
});

/** The hand-made invoice with a bank box under the address, as many real invoices print one. */
const WITH_BANK_BOX = rows(
  ...HAND_MADE.slice(0, 6),
  [[6, "Payment details"]],
  [
    [6, "Bank name"],
    [30, "Demo Bank (not a real bank)"],
  ],
  [
    [6, "Account number"],
    [30, "0000 0000 0000"],
  ],
  [
    [6, "SWIFT code"],
    [30, "DEMOZZ00"],
  ],
  ...HAND_MADE.slice(6),
);

describe("the invoice's bank box (S16)", () => {
  it("gives no field that holds a bank name, an account number or a SWIFT code", () => {
    const { outcome } = invoiceReading(rulePages(WITH_BANK_BOX));
    expect(outcome.fields.length).toBeGreaterThan(0);
    // The box stands under the address: only its captions can reach billTo.
    expect(outcome.fields.find((f) => f.id === "billTo")?.value).toBe(
      "Lot 9, Jalan Foxglove 14",
    );
    for (const field of outcome.fields) {
      for (const text of [field.value, field.printed, field.claimed]) {
        expect(text ?? "", field.id).not.toContain("0000 0000 0000");
        expect(text ?? "", field.id).not.toContain("DEMOZZ00");
        expect(text ?? "", field.id).not.toContain("Demo Bank");
      }
    }
  });
});

describe("the invoice vocabulary", () => {
  const targetOf = (label: string) =>
    INVOICE_VOCABULARY.labelRows.find((row) => row.labels.includes(label))
      ?.target;

  it.each([
    ["invoice number", "invoiceNumber"],
    ["invoice no", "invoiceNumber"],
    ["inv no", "invoiceNumber"],
    ["invoice #", "invoiceNumber"],
    ["tax invoice no", "invoiceNumber"],
    ["commercial invoice no", "invoiceNumber"],
    ["invoice date", "invoiceDate"],
    ["date of invoice", "invoiceDate"],
    ["inv date", "invoiceDate"],
    ["due date", "dueDate"],
    ["payment due", "dueDate"],
    ["payment due date", "dueDate"],
    ["due by", "dueDate"],
    ["pay by", "dueDate"],
    ["your po", "poNumber"],
    ["customer po", "poNumber"],
    ["your reference", "poNumber"],
    ["your ref", "poNumber"],
    ["your order ref", "poNumber"],
    ["terms", "paymentTerms"],
    ["delivery terms", "incoterms"],
    ["balance due", "total"],
  ])("labels %s as %s", (label, target) => {
    expect(targetOf(label)).toBe(target);
  });

  it("holds no label of a key an invoice does not have, and no due amounts", () => {
    const targets = INVOICE_VOCABULARY.labelRows.map((row) => row.target);
    for (const left of [
      "customerNumber",
      "poDate",
      "requiredDate",
      "buyerContact",
      "amountDue",
      "balanceDue",
    ]) {
      expect(targets).not.toContain(left);
    }
  });

  it("reads 30 lines at most", () => {
    expect(INVOICE_VOCABULARY.maxLines).toBe(30);
  });
});
