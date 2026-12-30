import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEMO_DIRECTORY,
  piOracleAnswer,
  readTruth,
} from "../../../../../test/support/oracle-answer.js";
import {
  PdfReaderProcess,
  type ReaderSettings,
} from "../../reader/pdf-reader-process.js";
import type { IndexedPage } from "../text-layer.js";
import { TextLayerIndexer } from "../text-layer-indexer.js";
import { PiExtractionAssembler } from "./pi-extraction.js";

// proforma invoice read and checked by the one assembler with its set and checks (A-2,
// ADR 0096): the ceiling of the rules on the demo documents.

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

/** The proforma invoices among the demo files, and whose paper each is. */
const DEMOS = [
  ["pi-so-0051", "OWN"],
  ["pi-so-0063", "OWN"],
  ["pi-so-0075", "OWN"],
  ["vendor-pi-po-0061", "VENDOR"],
  ["vendor-pi-po-0061-other-account", "VENDOR"],
] as const;

/** Printed on the demo documents and in the ground truth, and never a field (ADR 0096 decision 10). */
const NOT_READ_BY_DESIGN: readonly string[] = [
  "bankBeneficiary",
  "bankName",
  "bankAccountNo",
  "swiftCode",
  "iban",
];

const KEPT_REASONS = [
  "found_where_pointed",
  "format_checked",
  "line_adds_up",
  "total_adds_up",
];

const assembler = new PiExtractionAssembler();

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

describe("the proforma invoice's rules on the demo documents", () => {
  it.each(DEMOS)(
    "reads %s with a perfect reader's answer: every field of the set exact at 0.95, and no bank detail",
    async (name, issuer) => {
      const pages = await pagesOf(name);
      const truth = readTruth(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.json`), "utf8"),
      );
      const answer = piOracleAnswer(truth, pages);
      const outcome = assembler.assemble(answer, pages, issuer);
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
      for (const key of NOT_READ_BY_DESIGN) {
        expect(byId.has(key), key).toBe(false);
      }
      expect(byId.get("total")?.reasons).toContain("total_adds_up");
      expect(byId.get("amountDue")?.reasons).not.toContain("due_not_checked");
      expect(byId.get("balanceDue")?.reasons).not.toContain(
        "due_does_not_add_up",
      );
    },
    60_000,
  );
});
