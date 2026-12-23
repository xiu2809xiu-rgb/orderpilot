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
  packingListReading,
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
import {
  PACKING_LIST_TOTAL_CAPTIONS,
  PACKING_LIST_VOCABULARY,
} from "./packing-list-rule-words.js";

// The Mock AI's rules for a packing list (A-2, ADR 0096), tried on the demo
// packing lists, on five made in the test from orders no demo file uses, and
// on pages laid out the way no generator of ours lays them out. The rules were
// written from what packing lists do, never from these files.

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

/** Printed on a demo packing list and in its truth, and not read by design (ADR 0096 decision 1). */
const NOT_READ_BY_DESIGN = [
  "lines.cartons",
  "lines.grossWeight",
  "totalCartons",
  "totalGrossWeight",
];
const REQUIRED = [
  "packingListNumber",
  "poNumber",
  "lines.partNumber",
  "lines.quantity",
];

async function pagesFrom(bytes: Uint8Array): Promise<IndexedPage[]> {
  const result = await new PdfReaderProcess(SETTINGS).read(bytes);
  if (result.kind !== "read") {
    throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
  }
  return new TextLayerIndexer().index(result.pages);
}

/** The truth as the reader may be asked for it: what is printed and is a field of a packing list. */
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
  const { outcome } = packingListReading(pages);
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
  expect(outcome.warnings, name).toEqual([]);
}

describe("the packing list rule reader on the demo packing lists", () => {
  it.each(["pl-so-0026", "pl-so-0041-mismatch"])(
    "reads %s: every printed field of the set right, and no carton or weight read",
    async (name) => {
      const pages = await pagesFrom(
        new Uint8Array(readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`))),
      );
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      );
      expectReadRight(name, pages, truth.fields);
      const { outcome } = packingListReading(pages);
      expect(outcome.fields.some((f) => f.id.includes("cartons"))).toBe(false);
      expect(outcome.fields.some((f) => f.id.includes("rossWeight"))).toBe(
        false,
      );
    },
    60_000,
  );

  it("reads the planted 108 of the mismatch packing list as a quantity, not the 6 cartons beside it", async () => {
    const pages = await pagesFrom(
      new Uint8Array(
        readFileSync(resolve(DEMO_DIRECTORY, "pl-so-0041-mismatch.pdf")),
      ),
    );
    const { outcome } = packingListReading(pages);
    const values = outcome.fields
      .filter((f) => f.key === "lines.quantity")
      .map((f) => f.value);
    expect(values).toEqual(["108", "4", "30"]);
    expect(outcome.fields.find((f) => f.id === "totalQuantity")?.value).toBe(
      "142",
    );
  }, 60_000);
});

describe("the packing list rule reader on five packing lists made here from orders no demo file uses", () => {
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
    "reads the packing list of the order at place %i",
    async (at) => {
      const order = orders[at];
      if (order === undefined) throw new Error("no order");
      const { pdf, truth } = await renderDemoFile(
        {
          stem: `packing-list-${order.header.no}`,
          orderNo: order.header.no,
          kind: "PACKING_LIST",
          scanned: false,
          purpose: "A packing list made in a test.",
        },
        dataset,
      );
      expectReadRight(order.header.no, await pagesFrom(pdf), truth.fields);
    },
    60_000,
  );
});

const rows = (...r: RuleRowSpec[]): RuleRowSpec[] => r;

/** A packing list laid out as no generator of ours lays it out: other labels, other columns. */
const HAND_MADE = rows(
  [
    [6, "Packing List No.: PL-2026-77"],
    [60, "Date: 2026-11-09"],
  ],
  [[6, "Your PO No.: LH-2026-0457"]],
  [[6, "Consignee"]],
  [[6, "Larkspur Hardware Sdn Bhd"]],
  [[6, "Ship to"]],
  [[6, "Lot 9, Jalan Foxglove 14, Shah Mirela 40000, Malaysia"]],
  [
    [6, "Item"],
    [14, "Part number"],
    [32, "Description"],
    [60, "Qty"],
    [70, "No. of cartons"],
    [84, "G.W. (kg)"],
  ],
  [
    [6, "1"],
    [14, "LH-HX-4421"],
    [32, "Cordless drill driver"],
    [60, "25"],
    [70, "3"],
    [84, "41.5"],
  ],
  [
    [6, "2"],
    [14, "LH-HX-7710"],
    [32, "Impact socket set"],
    [60, "12"],
    [70, "2"],
    [84, "18.0"],
  ],
  [
    [60, "Total qty"],
    [84, "37"],
  ],
  [
    [60, "Total cartons"],
    [84, "5"],
  ],
);

describe("the packing list rule reader on a page laid out by hand", () => {
  const { outcome } = packingListReading(rulePages(HAND_MADE));
  const valueOf = (id: string) =>
    outcome.fields.find((f) => f.id === id)?.value;

  it("reads the labels it has never been shown a file of", () => {
    expect(valueOf("packingListNumber")).toBe("PL-2026-77");
    expect(valueOf("packingListDate")).toBe("2026-11-09");
    expect(valueOf("poNumber")).toBe("LH-2026-0457");
    expect(valueOf("customerName")).toBe("Larkspur Hardware Sdn Bhd");
    expect(valueOf("totalQuantity")).toBe("37");
  });

  it("never takes a Cartons or G.W. column beside Qty for the quantity, and reads no carton or weight", () => {
    expect(
      outcome.fields
        .filter((f) => f.key === "lines.quantity")
        .map((f) => f.value),
    ).toEqual(["25", "12"]);
    expect(valueOf("totalQuantity")).not.toBe("5");
    expect(outcome.fields.some((f) => f.value === "41.5")).toBe(false);
  });

  it("ends the item table at a total of cartons, so the row is no line", () => {
    expect(outcome.lines).toBe(2);
  });
});

describe("the packing list vocabulary", () => {
  const targetOf = (label: string) =>
    PACKING_LIST_VOCABULARY.labelRows.find((row) => row.labels.includes(label))
      ?.target;

  it.each([
    ["packing list number", "packingListNumber"],
    ["packing list no", "packingListNumber"],
    ["pl no", "packingListNumber"],
    ["packing slip no", "packingListNumber"],
    ["packing list date", "packingListDate"],
    ["pl date", "packingListDate"],
    ["total quantity", "totalQuantity"],
    ["total qty", "totalQuantity"],
    ["total units", "totalQuantity"],
    ["total pcs", "totalQuantity"],
    ["po number", "poNumber"],
    ["your po no", "poNumber"],
    ["customer po", "poNumber"],
    ["your ref", "poNumber"],
    ["consignee", "customerName"],
    ["ship to", "shipTo"],
  ])("labels %s as %s", (label, target) => {
    expect(targetOf(label)).toBe(target);
  });

  it("moves consignee from the ship-to to the customer, and holds no label of a key a packing list does not have", () => {
    const shipTo = PACKING_LIST_VOCABULARY.labelRows.find(
      (row) => row.target === "shipTo",
    );
    expect(shipTo?.labels).not.toContain("consignee");
    expect(shipTo?.loose).not.toContain("consignee");
    const targets = PACKING_LIST_VOCABULARY.labelRows.map((row) => row.target);
    for (const left of [
      "currency",
      "total",
      "customerNumber",
      "poDate",
      "billTo",
    ]) {
      expect(targets).not.toContain(left);
    }
  });

  it.each(PACKING_LIST_TOTAL_CAPTIONS)(
    "knows %s as a caption that ends the table, never as a field",
    (caption) => {
      expect(PACKING_LIST_VOCABULARY.captions).toContain(caption);
      expect(PACKING_LIST_VOCABULARY.tableEndCaptions).toContain(caption);
    },
  );

  it.each([
    "cartons",
    "ctns",
    "ctn",
    "packages",
    "pkgs",
    "gross kg",
    "gross weight",
    "gross wt",
    "g w",
    "gw",
    "kgs",
    "net weight",
    "nw",
  ])("knows the heading %s as a column that is never read", (phrase) => {
    const word = PACKING_LIST_VOCABULARY.headingWords.find(
      (w) => w.words.join(" ") === phrase,
    );
    expect(word?.kind).toBe("other");
  });

  it("starts the table at three of its own kinds, and reads no price cell", () => {
    expect(PACKING_LIST_VOCABULARY.tableOwnKinds).toEqual([
      "part",
      "description",
      "quantity",
    ]);
    expect(PACKING_LIST_VOCABULARY.lineCells).toEqual([
      "part",
      "description",
      "quantity",
    ]);
    expect(
      PACKING_LIST_VOCABULARY.headingWords.some((w) => w.kind === "unitPrice"),
    ).toBe(false);
  });
});
