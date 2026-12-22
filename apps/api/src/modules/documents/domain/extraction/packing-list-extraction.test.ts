import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEMO_DIRECTORY,
  packingListOracleAnswer,
  readTruth,
} from "../../../../../test/support/oracle-answer.js";
import { hostilePo, segment } from "../../../../../test/support/segments.js";
import {
  PdfReaderProcess,
  type ReaderSettings,
} from "../../reader/pdf-reader-process.js";
import type { IndexedPage } from "../text-layer.js";
import { TextLayerIndexer } from "../text-layer-indexer.js";
import type { ModelCell } from "./po-model-schema.js";
import { PackingListExtractionAssembler } from "./packing-list-extraction.js";
import type { PackingListModelAnswer } from "./packing-list-wire-schema.js";

// A packing list read and checked by the one assembler with the packing list's
// set and checks (A-2, ADR 0096): the ceiling of the rules on the two demo
// packing lists, then the sum of the quantities, the one arithmetic it has.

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

const DEMOS = ["pl-so-0026", "pl-so-0041-mismatch"] as const;

/** Printed on the demo packing lists and in the ground truth, and not read by design (ADR 0096 decision 1). */
const NOT_READ_BY_DESIGN = [
  "lines.cartons",
  "lines.grossWeight",
  "totalCartons",
  "totalGrossWeight",
];

const KEPT_REASONS = [
  "found_where_pointed",
  "format_checked",
  "line_adds_up",
  "total_adds_up",
];

const assembler = new PackingListExtractionAssembler();

async function pagesOf(name: string): Promise<IndexedPage[]> {
  const bytes = new Uint8Array(
    readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`)),
  );
  const result = await new PdfReaderProcess(SETTINGS).read(bytes);
  if (result.kind !== "read") {
    throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
  }
  return new TextLayerIndexer().index(result.pages);
}

describe("the packing list's rules on the two demo packing lists", () => {
  it.each(DEMOS)(
    "reads %s with a perfect reader's answer: every field of the set exact at 0.95, and no carton or weight",
    async (name) => {
      const pages = await pagesOf(name);
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      );
      const outcome = assembler.assemble(
        packingListOracleAnswer(truth, pages),
        pages,
      );
      if (!outcome.ok) throw new Error(outcome.reason);
      expect(outcome.warnings).toEqual([]);
      const expectedFields = truth.fields.filter(
        (f) => !NOT_READ_BY_DESIGN.includes(f.key),
      );
      expect(outcome.fields).toHaveLength(expectedFields.length);
      const byId = new Map(outcome.fields.map((f) => [f.id, f]));
      for (const expected of expectedFields) {
        const field = byId.get(expected.id);
        if (field === undefined) throw new Error(`No field ${expected.id}`);
        const where = `${name} ${expected.id}`;
        expect(field.evidence, where).toBe("exact");
        expect(field.value, where).toBe(expected.value);
        expect(field.page, where).toBe(expected.page);
        expect(field.confidence, where).toBe(0.95);
        expect(
          field.reasons.filter((r) => !KEPT_REASONS.includes(r)),
          where,
        ).toEqual([]);
      }
      expect(byId.get("totalQuantity")?.reasons).toContain("total_adds_up");
    },
    60_000,
  );

  it("reads the planted quantity of the mismatch packing list as 108, required and sure, with its page and box", async () => {
    const pages = await pagesOf("pl-so-0041-mismatch");
    const truth = readTruth(
      readFileSync(resolve(DEMO_DIRECTORY, "pl-so-0041-mismatch.json"), "utf8"),
    );
    const outcome = assembler.assemble(
      packingListOracleAnswer(truth, pages),
      pages,
    );
    if (!outcome.ok) throw new Error(outcome.reason);
    const quantity = outcome.fields.find((f) => f.id === "lines.quantity[0]");
    expect(quantity).toMatchObject({
      value: "108",
      required: true,
      page: 1,
    });
    expect(quantity?.confidence).toBeGreaterThanOrEqual(0.9);
    expect(quantity?.box).not.toBeNull();
  });
});

const said = (text: string, ...at: string[]): ModelCell => ({
  text,
  at,
  certainty: "clear",
});

const NO_HEADER: PackingListModelAnswer["header"] = {
  packingListNumber: said("PO-ZZ-1001", "s3"),
  packingListDate: null,
  poNumber: said("PO-ZZ-1001", "s3"),
  customerName: said("Zarnoth Trading Ltd", "s1"),
  shipTo: null,
};

/** The fixture page with one piece more, "12" on its own row: the total of 10 and 2. */
const withTotal = (text: string) =>
  hostilePo(segment(25, 9, text, [0.55, 0.45, 0.05, 0.02]));

const answerOf = (
  totalText: string | null,
  quantities: readonly (string | null)[],
  header = NO_HEADER,
): PackingListModelAnswer => ({
  header,
  lines: quantities.map((q, n) => ({
    partNumber: said(
      n === 0 ? "ZZ-PART-1" : "ZZ-PART-2",
      n === 0 ? "s14" : "s19",
    ),
    description: null,
    quantity: q === null ? null : said(q, n === 0 ? "s16" : "s21"),
  })),
  totals: {
    totalQuantity: totalText === null ? null : said(totalText, "s25"),
  },
  warnings: [],
});

function fieldsOf(answer: PackingListModelAnswer, pages = withTotal("12")) {
  const outcome = assembler.assemble(answer, pages);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome;
}

describe("a packing list's quantities against its total quantity (S7)", () => {
  it("confirms a total that adds up and gives no quantity a line-arithmetic cap", () => {
    const out = fieldsOf(answerOf("12", ["10", "2"]));
    const total = out.fields.find((f) => f.id === "totalQuantity");
    expect(total?.reasons).toContain("total_adds_up");
    expect(total?.confidence).toBe(0.95);
    for (const field of out.fields.filter((f) => f.key === "lines.quantity")) {
      expect(field.reasons).not.toContain("line_not_checked");
      expect(field.reasons).not.toContain("total_does_not_add_up");
      expect(field.confidence).toBe(0.95);
    }
    expect(out.warnings).toEqual([]);
  });

  it("caps the total and every line quantity at 0.6 when they do not add up, and warns", () => {
    const out = fieldsOf(answerOf("13", ["10", "2"]), withTotal("13"));
    const total = out.fields.find((f) => f.id === "totalQuantity");
    expect(total?.confidence).toBe(0.6);
    expect(total?.reasons).toContain("total_does_not_add_up");
    expect(total?.uncertain).toBe(true);
    const quantities = out.fields.filter((f) => f.key === "lines.quantity");
    expect(quantities).toHaveLength(2);
    for (const field of quantities) {
      expect(field.confidence).toBe(0.6);
      expect(field.reasons).toContain("total_does_not_add_up");
    }
    expect(out.warnings).toEqual(["lines_do_not_add_up"]);
  });

  it("caps a total at 0.85 when a line quantity is missing, so it cannot be checked", () => {
    const out = fieldsOf(answerOf("12", ["10", null]));
    const total = out.fields.find((f) => f.id === "totalQuantity");
    expect(total?.confidence).toBe(0.85);
    expect(total?.reasons).toContain("total_not_checked");
    expect(out.warnings).toEqual([]);
  });

  it("caps a total at 0.85 when the lines are not read at all", () => {
    const out = fieldsOf(answerOf("12", []));
    const total = out.fields.find((f) => f.id === "totalQuantity");
    expect(total?.reasons).toContain("total_not_checked");
  });

  it("checks nothing and caps nothing when no total is printed", () => {
    const out = fieldsOf(answerOf(null, ["10", "2"]));
    expect(out.fields.some((f) => f.key === "totalQuantity")).toBe(false);
    for (const field of out.fields.filter((f) => f.key === "lines.quantity")) {
      expect(field.reasons).not.toContain("total_does_not_add_up");
    }
    expect(out.warnings).toEqual([]);
  });
});

describe("the other checks of a packing list", () => {
  it("caps a consignee named Spectra at 0.5", () => {
    const out = fieldsOf(
      answerOf("12", ["10", "2"], {
        ...NO_HEADER,
        customerName: said("Zarnoth Trading Ltd", "s1"),
      }),
    );
    expect(
      out.fields.find((f) => f.id === "customerName")?.reasons,
    ).not.toContain("customer_is_supplier");
    const pages = hostilePo(
      segment(26, 0, "Spectra Innovations", [0.06, 0.02, 0.2, 0.02]),
    );
    const supplier = assembler.assemble(
      answerOf("12", ["10", "2"], {
        ...NO_HEADER,
        customerName: said("Spectra Innovations", "s26"),
      }),
      pages,
    );
    if (!supplier.ok) throw new Error(supplier.reason);
    const customer = supplier.fields.find((f) => f.id === "customerName");
    expect(customer?.reasons).toContain("customer_is_supplier");
    expect(customer?.confidence).toBe(0.5);
  });

  it("caps a quantity read from another row than its part number's", () => {
    // Line 0's quantity is cited from the piece on line 1's row.
    const shifted: PackingListModelAnswer = {
      ...answerOf("12", ["10", "2"]),
      lines: [
        {
          partNumber: said("ZZ-PART-1", "s14"),
          description: null,
          quantity: said("2", "s21"),
        },
        {
          partNumber: said("ZZ-PART-2", "s19"),
          description: null,
          quantity: said("2", "s21"),
        },
      ],
    };
    const out = fieldsOf(shifted);
    const first = out.fields.find((f) => f.id === "lines.quantity[0]");
    expect(first?.reasons).toContain("line_rows_differ");
    expect(first?.confidence).toBeLessThanOrEqual(0.6);
  });

  it("makes a missing part number or quantity a field at 0 with required_missing (S9)", () => {
    const out = fieldsOf(answerOf("12", [null, "2"]));
    const missing = out.fields.find((f) => f.id === "lines.quantity[0]");
    expect(missing).toMatchObject({
      value: null,
      confidence: 0,
      reasons: ["required_missing"],
    });
  });

  it("takes the value from the page, never from the model: a quantity quoted 120 where 108 is printed stores no value (S3)", () => {
    const pages = hostilePo(segment(25, 9, "108", [0.55, 0.45, 0.05, 0.02]));
    const lie: PackingListModelAnswer = {
      ...answerOf(null, []),
      lines: [
        {
          partNumber: said("ZZ-PART-1", "s14"),
          description: null,
          quantity: said("120", "s25"),
        },
      ],
    };
    const out = fieldsOf(lie, pages);
    const quantity = out.fields.find((f) => f.id === "lines.quantity[0]");
    expect(quantity?.value).toBeNull();
    expect(quantity?.confidence).toBeLessThanOrEqual(0.4);
    expect(quantity?.reasons).toContain("not_found_on_page");
  });
});
