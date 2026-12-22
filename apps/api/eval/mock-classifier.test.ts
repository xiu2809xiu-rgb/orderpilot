import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "../../../packages/synthetic-documents/src/holdout.js";
import { harness } from "../test/support/gateway-harness.js";
import type { AiCallContext } from "../src/modules/ai/domain/ai-call-context.js";
import { classifyMockScript } from "../src/modules/documents/classify-mock-script.js";
import {
  CLASSIFY_DOCUMENT_FEATURE,
  CLASSIFY_DOCUMENT_PROMPT_VERSION,
  classifyCall,
} from "../src/modules/documents/domain/extraction/classify-prompt.js";
import { typeAnswerFromWire } from "../src/modules/documents/domain/extraction/classify-wire-schema.js";
import { PoPromptRenderer } from "../src/modules/documents/domain/extraction/po-prompt.js";
import { TypeAssembler } from "../src/modules/documents/domain/extraction/type-assembler.js";
import { TextLayerIndexer } from "../src/modules/documents/domain/text-layer-indexer.js";
import { PdfReaderProcess } from "../src/modules/documents/reader/pdf-reader-process.js";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { READER_SETTINGS } from "./eval-settings.js";
import { MockClassifier, type TypeReading } from "./mock-classifier.js";
import { loadTypeCases, type TypeCase } from "./type-catalogue.js";

// The first real run of the Mock AI's title rules on the 70 documents of the
// type figure: 36 hold-out POs and 15 house documents were never read by a test
// before this one. A case that is not at its true type is a finding about the
// rules, and the story stops there (decision 3 of #621).

const folder = mkdtempSync(join(tmpdir(), "eval-mock-classifier-"));
const folders = { ...EVAL_FOLDERS, holdout: folder };
const classifier = new MockClassifier();
let cases: TypeCase[] = [];

interface Both {
  mine: TypeReading | string;
  app:
    | {
        type: string;
        confidence: number;
        uncertain: boolean;
        reasons: readonly string[];
      }
    | string;
}
const both = new Map<string, Both>();
let elapsedMs = 0;

const context: AiCallContext = {
  feature: CLASSIFY_DOCUMENT_FEATURE,
  promptVersion: CLASSIFY_DOCUMENT_PROMPT_VERSION,
  classification: "confidential",
  origin: "synthetic",
  actor: null,
  traceId: "trace-mock-classifier-parity",
  documentId: "doc-mock-classifier-parity",
};

/** The app's own path: the real gateway with the real script, then the assembler, as the app's classify tests build it. */
async function throughTheApp(pdfPath: string) {
  const result = await new PdfReaderProcess(READER_SETTINGS).read(
    new Uint8Array(readFileSync(pdfPath)),
  );
  if (result.kind !== "read") throw new Error(`refused: ${result.code}`);
  const pages = new TextLayerIndexer().index(result.pages);
  const shown = new PoPromptRenderer().render(pages);
  if (!shown.ok) throw new Error(shown.reason);
  const h = harness({ limits: { maxOutputTokens: 8_192 } });
  h.scripts.register(CLASSIFY_DOCUMENT_FEATURE, classifyMockScript);
  const answer = await h.gateway.generateObject(
    context,
    classifyCall(shown.text),
  );
  return new TypeAssembler().assemble(typeAnswerFromWire(answer.object), pages);
}

const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : "unknown error";

beforeAll(async () => {
  const files = [
    ...(await generateHoldoutFiles()),
    ...(await generateHoldoutTypeFiles()),
  ];
  for (const file of files) writeFileSync(join(folder, file.name), file.bytes);
  cases = loadTypeCases(folders);
  const started = performance.now();
  const mine = new Map<string, TypeReading | string>();
  for (const c of cases) {
    mine.set(
      c.id,
      await classifier.classify(c.pdfPath).catch((e: unknown) => messageOf(e)),
    );
  }
  elapsedMs = performance.now() - started;
  for (const c of cases) {
    const app = await throughTheApp(c.pdfPath)
      .then((s) => ({
        type: s.type,
        confidence: s.confidence,
        uncertain: s.uncertain,
        reasons: s.reasons,
      }))
      .catch((e: unknown) => messageOf(e));
    both.set(c.id, { mine: mine.get(c.id) ?? "no result", app });
  }
  console.log(
    `MOCK-CLASSIFIER reads of ${String(cases.length)} documents: ${elapsedMs.toFixed(0)} ms`,
  );
}, 600_000);

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const typeOf = (r: Both["mine"] | Both["app"]): string =>
  typeof r === "string"
    ? `error: ${r}`
    : `${r.type} at ${String(r.confidence)}`;

describe("the Mock classifier on the 70 documents", () => {
  it("reads 70 documents", () => {
    expect(cases).toHaveLength(70);
    expect(both.size).toBe(70);
  });

  it("reads every one at its true type", () => {
    const wrong = cases
      .filter((c) => {
        const r = both.get(c.id)?.mine;
        return typeof r === "string" || r?.type !== c.expected;
      })
      .map(
        (c) =>
          `${c.id} wants ${c.expected}, MockClassifier ${typeOf(both.get(c.id)?.mine ?? "none")}`,
      );
    expect(wrong).toEqual([]);
  });

  it("gives the same type, confidence, uncertainty and reasons as the app's own script on each one", () => {
    const differ = cases
      .filter((c) => {
        const b = both.get(c.id);
        if (b === undefined) return true;
        if (typeof b.mine === "string" || typeof b.app === "string") {
          return b.mine !== b.app;
        }
        return (
          b.mine.type !== b.app.type ||
          b.mine.confidence !== b.app.confidence ||
          b.mine.uncertain !== b.app.uncertain ||
          JSON.stringify(b.mine.reasons) !== JSON.stringify(b.app.reasons)
        );
      })
      .map(
        (c) =>
          `${c.id}: MockClassifier ${typeOf(both.get(c.id)?.mine ?? "none")}; app ${typeOf(both.get(c.id)?.app ?? "none")}`,
      );
    expect(differ).toEqual([]);
  });
});

describe("what the Mock classifier may and may not use", () => {
  const demo = (stem: string) => resolve(EVAL_FOLDERS.demo, `${stem}.pdf`);
  const scratch = mkdtempSync(join(tmpdir(), "eval-mock-classifier-names-"));
  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it("throws for a scan with no text layer, and never answers OTHER", async () => {
    await expect(
      classifier.classify(demo("po-letter-so-0120-scanned")),
    ).rejects.toThrow(/refused|not rendered/);
  });

  it("throws for a file that is not a PDF", async () => {
    const path = join(scratch, "not-a-pdf.pdf");
    writeFileSync(path, "this is not a pdf");
    await expect(classifier.classify(path)).rejects.toThrow();
  });

  it("reads the bytes, not the file name: a PI called po-fake and a PO called pi-so-9999", async () => {
    const fakePo = join(scratch, "po-fake.pdf");
    copyFileSync(demo("pi-so-0051"), fakePo);
    expect((await classifier.classify(fakePo)).type).toBe("PROFORMA_INVOICE");
    const fakePi = join(scratch, "pi-so-9999.pdf");
    copyFileSync(demo("po-boxed-so-0102"), fakePi);
    expect((await classifier.classify(fakePi)).type).toBe("CUSTOMER_PO");
  });

  it("reads the text layer, not the metadata: a PI whose title, subject and keywords say purchase order", async () => {
    const doc = await PDFDocument.load(readFileSync(demo("pi-so-0051")), {
      updateMetadata: false,
    });
    doc.setTitle("PURCHASE ORDER SO-0051");
    doc.setSubject("PURCHASE ORDER");
    doc.setKeywords(["CUSTOMER_PO", "PURCHASE ORDER"]);
    const path = join(scratch, "pi-with-po-metadata.pdf");
    writeFileSync(path, await doc.save());
    const reading = await classifier.classify(path);
    expect(reading.type).toBe("PROFORMA_INVOICE");
    expect(reading.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("holds no clock, no network and no environment", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "mock-classifier.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/\bDate\b|fetch\(|process\.env|Math\.random/);
  });
});
