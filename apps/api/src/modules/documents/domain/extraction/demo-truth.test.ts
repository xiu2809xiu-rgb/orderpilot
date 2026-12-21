import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEMO_DIRECTORY,
  oracleAnswer,
  readTruth,
} from "../../../../../test/support/oracle-answer.js";
import {
  PdfReaderProcess,
  type ReaderSettings,
} from "../../reader/pdf-reader-process.js";
import type { IndexedPage } from "../text-layer.js";
import { TextLayerIndexer } from "../text-layer-indexer.js";
import { InstructionTextScan } from "./instruction-scan.js";
import { PoExtractionAssembler } from "./po-extraction.js";

// The ceiling of the rules: a perfect reader, given the real text layer of the
// five demo POs, gets every field of the ground truth back exact, with its
// value, its page and a box around the truth box's centre. A real model can
// only do worse (step 8 of plan #486 measures how much).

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

const DEMOS = [
  "po-boxed-so-0102",
  "po-branded-so-0101",
  "po-letter-so-0119",
  "po-table-so-0041",
  "po-table-so-0115",
] as const;

const KEPT_REASONS = [
  "found_where_pointed",
  "format_checked",
  "line_adds_up",
  "total_adds_up",
];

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

const truthOf = (name: string) =>
  readTruth(readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"));

describe("the extraction rules on the demo POs", () => {
  it.each(DEMOS)(
    "finds no hidden text and no instruction-like text on %s",
    async (name) => {
      const pages = await pagesOf(name);
      const hidden = pages.flatMap((p) =>
        p.segments
          .filter((s) => s.flags.some((f) => f.flag === "hidden"))
          .map((s) => `${s.id} p${String(p.pageNo)} ${s.text}`),
      );
      expect(hidden).toEqual([]);
      expect([...new InstructionTextScan().scan(pages)]).toEqual([]);
    },
    60_000,
  );

  it.each(DEMOS)(
    "reads %s with a perfect reader's answer: every ground-truth field exact, with its value, page and box, at 0.95",
    async (name) => {
      const pages = await pagesOf(name);
      const truth = truthOf(name);
      const outcome = new PoExtractionAssembler().assemble(
        oracleAnswer(truth, pages),
        pages,
      );
      if (!outcome.ok) throw new Error(outcome.reason);
      expect(outcome.warnings).toEqual([]);
      const byId = new Map(outcome.fields.map((f) => [f.id, f]));
      expect(outcome.fields).toHaveLength(truth.fields.length);
      for (const expected of truth.fields) {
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
        const [x, y, w, h] = expected.box;
        const [fx, fy, fw, fh] = field.box ?? [-1, -1, 0, 0];
        const inside =
          x + w / 2 >= fx &&
          x + w / 2 <= fx + fw &&
          y + h / 2 >= fy &&
          y + h / 2 <= fy + fh;
        expect(
          inside,
          `${where}: truth box ${JSON.stringify(expected.box)}, field box ${JSON.stringify(field.box)}`,
        ).toBe(true);
      }
    },
    60_000,
  );
});
