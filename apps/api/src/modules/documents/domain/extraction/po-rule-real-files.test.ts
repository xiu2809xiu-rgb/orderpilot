import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PO_DOCUMENT_REQUIRED_KEYS } from "@orderpilot/shared";
import {
  DEMO_DIRECTORY,
  readTruth,
  type TruthField,
} from "../../../../../test/support/oracle-answer.js";
import { judge } from "../../../../../test/support/rule-pages.js";
import {
  PdfReaderProcess,
  type ReaderSettings,
} from "../../reader/pdf-reader-process.js";
import type { IndexedPage } from "../text-layer.js";
import { TextLayerIndexer } from "../text-layer-indexer.js";
import { PoExtractionAssembler } from "./po-extraction.js";
import { PoPromptParser } from "./po-prompt-parser.js";
import { PoPromptRenderer } from "./po-prompt.js";
import { PoRuleReader } from "./po-rule-reader.js";

// The rule reader on real files, through the step 2 reader, the text of the
// prompt, and the assembler of ADR 0078. Five are the demo POs with a text
// layer. The sixth was written as HTML and printed by Chromium, so a browser's
// print engine laid its text out and not the generator of the demos.
//
// The rules were written from what purchase orders do, never from these
// files. Where a file has a field that no general rule reaches, it is listed
// below by file and field, with why. The test fails when a listed miss is
// fixed, so the list cannot go stale.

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

const FIXTURES = resolve(
  import.meta.dirname,
  "../../../../../test/fixtures/documents",
);

async function pagesOf(path: string): Promise<IndexedPage[]> {
  const bytes = new Uint8Array(readFileSync(path));
  const result = await new PdfReaderProcess(SETTINGS).read(bytes);
  if (result.kind !== "read") {
    throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
  }
  return new TextLayerIndexer().index(result.pages);
}

function reading(pages: readonly IndexedPage[]) {
  const shown = new PoPromptRenderer().render(pages);
  if (!shown.ok) throw new Error(shown.reason);
  const answer = new PoRuleReader().read(
    new PoPromptParser().parse(shown.text),
  );
  const outcome = new PoExtractionAssembler().assemble(answer, pages);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome;
}

const REQUIRED = new Set<string>(PO_DOCUMENT_REQUIRED_KEYS);
const requiredIds = (printed: Readonly<Record<string, string>>): string[] =>
  Object.keys(printed).filter((id) => REQUIRED.has(id.replace(/\[\d+\]$/, "")));

/** What no general rule reaches, by file and field, and why. */
const MISSES: readonly { file: string; field: string; why: string }[] = [
  {
    file: "po-letter-so-0119",
    field: "billTo",
    why: "The address is the letterhead under the customer's name and has no label, and an address with no label is not read: it could as well be a branch.",
  },
  {
    file: "po-letter-so-0119",
    field: "buyerContact",
    why: "The buyer is the name under 'Yours faithfully', and the reader only reads a contact that has a label.",
  },
];

const DEMOS = [
  "po-boxed-so-0102",
  "po-branded-so-0101",
  "po-letter-so-0119",
  "po-table-so-0041",
  "po-table-so-0115",
] as const;

const centreIn = (
  box: readonly number[],
  truth: TruthField["box"],
): boolean => {
  const [x, y, w, h] = truth;
  const [fx = -1, fy = -1, fw = 0, fh = 0] = box;
  return (
    x + w / 2 >= fx &&
    x + w / 2 <= fx + fw &&
    y + h / 2 >= fy &&
    y + h / 2 <= fy + fh
  );
};

describe("the rule reader on the demo POs with a text layer", () => {
  it.each(DEMOS)(
    "reads %s: every required field right, no wrong value at 0.9 or more, and only the listed misses",
    async (name) => {
      const pages = await pagesOf(resolve(DEMO_DIRECTORY, `${name}.pdf`));
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      );
      const printed = Object.fromEntries(
        truth.fields.map((f) => [f.id, f.value]),
      );
      const outcome = reading(pages);
      const result = judge(outcome, printed);

      expect(result.wrongAtNinety, name).toEqual([]);
      expect(result.invented, name).toEqual([]);
      const listed = MISSES.filter((m) => m.file === name).map((m) => m.field);
      expect(result.missed.sort(), name).toEqual(listed.sort());
      for (const id of requiredIds(printed)) {
        expect(result.missed, `${name} ${id}`).not.toContain(id);
      }
      expect(outcome.warnings, name).toEqual([]);

      // A value read from the right piece sits on the truth's page and around the truth's box.
      const byId = new Map(outcome.fields.map((f) => [f.id, f]));
      for (const expected of truth.fields) {
        const field = byId.get(expected.id);
        if (field?.value !== expected.value) continue;
        expect(field.page, `${name} ${expected.id}`).toBe(expected.page);
        expect(
          centreIn(field.box ?? [], expected.box),
          `${name} ${expected.id} box ${JSON.stringify(field.box)}`,
        ).toBe(true);
      }
    },
    60_000,
  );
});

/** What the page of the Chromium PO prints, by field id. */
const CHROMIUM_PRINTED: Readonly<Record<string, string>> = {
  customerName: "Larkspur Hardware Sdn Bhd",
  customerNumber: "LH-7716",
  poNumber: "LH-2026-0457",
  poDate: "2026-11-09",
  requiredDate: "2026-11-23",
  currency: "USD",
  incoterms: "CIF Port Klang",
  paymentTerms: "30 days from invoice date",
  billTo:
    "Larkspur Hardware Sdn Bhd, Accounts Payable, Lot 9, Jalan Foxglove 14, Shah Mirela 40000, Malaysia",
  shipTo:
    "Larkspur Hardware Sdn Bhd, Receiving Dock 3, Plot 22, Jalan Tarragon, Port Selvane 42000, Malaysia",
  buyerContact: "Tomasz Whitlock",
  "lines.partNumber[0]": "LH-HX-4421",
  "lines.description[0]": "Cordless drill driver 18V kit",
  "lines.quantity[0]": "25",
  "lines.unitPrice[0]": "64.30",
  "lines.amount[0]": "1607.50",
  "lines.partNumber[1]": "LH-HX-7710",
  "lines.description[1]":
    "Impact socket set 1/2 inch, 32 piece, metric and imperial sizes",
  "lines.quantity[1]": "12",
  "lines.unitPrice[1]": "38.75",
  "lines.amount[1]": "465.00",
  "lines.partNumber[2]": "LH-HX-2093",
  "lines.description[2]": "Workshop LED lamp rechargeable",
  "lines.quantity[2]": "40",
  "lines.unitPrice[2]": "12.20",
  "lines.amount[2]": "488.00",
  subtotal: "2560.50",
  freight: "140.00",
  total: "2700.50",
};

describe("the rule reader on a PO that Chromium printed", () => {
  const path = resolve(FIXTURES, "synthetic-po-chromium.pdf");

  it("is a PDF that Chromium's print engine made, labelled as synthetic data", async () => {
    const bytes = readFileSync(path).toString("latin1");
    expect(bytes).toContain("Skia/PDF");
    const pages = await pagesOf(path);
    const text = pages.flatMap((p) => p.segments.map((s) => s.text)).join("\n");
    expect(text).toContain("Synthetic demo data");
    expect(
      readFileSync(resolve(FIXTURES, "synthetic-po-chromium.html"), "utf8"),
    ).toContain("Synthetic demo data");
  }, 60_000);

  it("reads every field of it, with no wrong value at 0.9 or more", async () => {
    const outcome = reading(await pagesOf(path));
    expect(judge(outcome, CHROMIUM_PRINTED)).toEqual({
      wrongAtNinety: [],
      invented: [],
      missed: [],
    });
    expect(outcome.warnings).toEqual([]);
    expect(outcome.lines).toBe(3);
    const byId = new Map(outcome.fields.map((f) => [f.id, f]));
    // The lines add up and so do the totals, so the checks of the assembler confirm them.
    expect(byId.get("total")?.reasons).toContain("total_adds_up");
    expect(byId.get("lines.amount[1]")?.reasons).toContain("line_adds_up");
  }, 60_000);
});
