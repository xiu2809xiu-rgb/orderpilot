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

/** Printed in the demo files and in their truth, and never a field (ADR 0096, 8.3). */
const NOT_READ_BY_DESIGN: readonly string[] = [
  "bankBeneficiary",
  "bankName",
  "bankAccountNo",
  "swiftCode",
];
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
): void {
  const printed = printedOf(fields);
  const { outcome } = piReading(pages);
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

describe("the a proforma invoice rule reader on the demo files", () => {
  it.each(["pi-so-0051", "pi-so-0063", "pi-so-0075"])(
    "reads %s: every printed field of the set right, and no bank detail read",
    async (name) => {
      const pages = await pagesFrom(
        new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`))),
      );
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      );
      expectReadRight(name, pages, truth.fields);
      const { outcome } = piReading(pages);
      for (const field of outcome.fields) {
        expect(field.value ?? "", field.id).not.toContain("0000 0000");
        expect(field.value ?? "", field.id).not.toContain("DEMOZZ");
      }
    },
    60_000,
  );
});

describe("the a proforma invoice rule reader on five made here from orders no demo file uses", () => {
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
  it.each(["pi-so-0051", "pi-so-0063", "pi-so-0075"])(
    "gives no field for the bank details of %s, and no field holds its account number or SWIFT code",
    async (name) => {
      const pages = await pagesFrom(
        new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`))),
      );
      const { outcome } = piReading(pages);
      for (const field of outcome.fields) {
        for (const text of [field.value, field.printed, field.claimed]) {
          expect(text ?? "", field.id).not.toContain("0000 0000 0000");
          expect(text ?? "", field.id).not.toContain("DEMOZZ00");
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

describe("a known gap: the payment box is in the page text a model is sent (ADR 0096, 8.3)", () => {
  // Not a safety row: the control is the origin rule, which refuses real data
  // before any call. This pins today's behaviour, so that whoever adds a filter
  // for the box changes this test on purpose.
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
