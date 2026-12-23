import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateHoldoutTypeFiles } from "../../../packages/synthetic-documents/src/holdout.js";
import type { GivenField } from "./accuracy-scorer.js";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { READER_SETTINGS } from "./eval-settings.js";
import { MockTypedExtractor } from "./mock-typed-extractor.js";
import {
  loadTypedFieldCases,
  type TypedFieldCase,
  type TypedFieldType,
} from "./typed-fields-catalogue.js";
import { DataFence } from "../src/modules/ai/domain/prompt-guard.js";
import {
  invoiceRuleMockScript,
  packingListRuleMockScript,
  piRuleMockScript,
} from "../src/modules/documents/field-rule-mock-scripts.js";
import { InvoiceExtractionAssembler } from "../src/modules/documents/domain/extraction/invoice-extraction.js";
import { invoiceExtractionCall } from "../src/modules/documents/domain/extraction/invoice-prompt.js";
import {
  invoiceAnswerFromWire,
  invoiceWireAnswerSchema,
} from "../src/modules/documents/domain/extraction/invoice-wire-schema.js";
import { PackingListExtractionAssembler } from "../src/modules/documents/domain/extraction/packing-list-extraction.js";
import { packingListExtractionCall } from "../src/modules/documents/domain/extraction/packing-list-prompt.js";
import {
  packingListAnswerFromWire,
  packingListWireAnswerSchema,
} from "../src/modules/documents/domain/extraction/packing-list-wire-schema.js";
import { PiExtractionAssembler } from "../src/modules/documents/domain/extraction/pi-extraction.js";
import { piExtractionCall } from "../src/modules/documents/domain/extraction/pi-prompt.js";
import {
  piAnswerFromWire,
  piWireAnswerSchema,
} from "../src/modules/documents/domain/extraction/pi-wire-schema.js";
import type { FieldsOutcome } from "../src/modules/documents/domain/extraction/fields-assembler.js";
import { PoPromptRenderer } from "../src/modules/documents/domain/extraction/po-prompt.js";
import { PdfReaderProcess } from "../src/modules/documents/reader/pdf-reader-process.js";
import { TextLayerIndexer } from "../src/modules/documents/domain/text-layer-indexer.js";

// The offline path of the typed-field figures must read what the app's own mock
// reads: the same fields, in the same order, with the same confidence. This is
// the app's path as the gateway builds it: the text goes into a fenced block
// (which drops control and invisible characters and CRLF), the real script of
// the feature answers in JSON, the wire schema parses it, and the type's
// assembler turns it into fields. It is never two calls of the offline path.

const reader = new PdfReaderProcess(READER_SETTINGS);

async function viaScript(
  pdfPath: string,
  type: TypedFieldType,
): Promise<GivenField[]> {
  const read = await reader.read(new Uint8Array(readFileSync(pdfPath)));
  if (read.kind !== "read") throw new Error(`refused: ${read.code}`);
  const pages = new TextLayerIndexer().index(read.pages);
  const shown = new PoPromptRenderer().render(pages);
  if (!shown.ok) throw new Error(`not rendered: ${shown.reason}`);
  const call =
    type === "PROFORMA_INVOICE"
      ? piExtractionCall(shown.text)
      : type === "SALES_INVOICE"
        ? invoiceExtractionCall(shown.text)
        : packingListExtractionCall(shown.text);
  const fence = new DataFence("abcdef0123456789");
  const userText = call.documents
    .map((d) => fence.wrap(d.label, d.text))
    .join("\n");
  const script =
    type === "PROFORMA_INVOICE"
      ? piRuleMockScript
      : type === "SALES_INVOICE"
        ? invoiceRuleMockScript
        : packingListRuleMockScript;
  const reply = script({
    request: { feature: "parity" } as never,
    turn: 0,
    userText,
    toolResults: [],
  });
  if (reply.kind !== "json") throw new Error(`the script gave ${reply.kind}`);
  // The wire is JSON text between the mock and the gateway, so go through it.
  const wire: unknown = JSON.parse(JSON.stringify(reply.value));
  let outcome: FieldsOutcome;
  if (type === "PROFORMA_INVOICE") {
    outcome = new PiExtractionAssembler().assemble(
      piAnswerFromWire(piWireAnswerSchema.parse(wire)),
      pages,
    );
  } else if (type === "SALES_INVOICE") {
    outcome = new InvoiceExtractionAssembler().assemble(
      invoiceAnswerFromWire(invoiceWireAnswerSchema.parse(wire)),
      pages,
    );
  } else {
    outcome = new PackingListExtractionAssembler().assemble(
      packingListAnswerFromWire(packingListWireAnswerSchema.parse(wire)),
      pages,
    );
  }
  if (!outcome.ok) throw new Error(`not assembled: ${outcome.reason}`);
  return outcome.fields.map((f) => ({
    id: f.id,
    value: f.value,
    confidence: f.confidence,
  }));
}

describe("the offline path of the typed-field figures", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-typed-parity-"));
  let cases: TypedFieldCase[] = [];

  beforeAll(async () => {
    for (const file of await generateHoldoutTypeFiles()) {
      writeFileSync(join(folder, file.name), file.bytes);
    }
    cases = loadTypedFieldCases({ ...EVAL_FOLDERS, holdout: folder });
  }, 300_000);

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it("reads every document as the app's own mock script does", async () => {
    const extractor = new MockTypedExtractor();
    expect(cases.length).toBeGreaterThanOrEqual(21);
    const unequal: string[] = [];
    for (const c of cases) {
      const offline = await extractor.extract(c.pdfPath, c.type);
      const app = await viaScript(c.pdfPath, c.type);
      expect(offline.length).toBeGreaterThan(0);
      try {
        expect(offline).toEqual(app);
      } catch {
        unequal.push(c.id);
      }
    }
    expect(unequal).toEqual([]);
  }, 300_000);
});
