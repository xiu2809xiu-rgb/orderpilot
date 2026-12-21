import { readFileSync } from "node:fs";
import type { GivenField } from "./accuracy-scorer.js";
import { READER_SETTINGS } from "./eval-settings.js";
import { PoExtractionAssembler } from "../src/modules/documents/domain/extraction/po-extraction.js";
import { PoPromptParser } from "../src/modules/documents/domain/extraction/po-prompt-parser.js";
import { PoPromptRenderer } from "../src/modules/documents/domain/extraction/po-prompt.js";
import { PoRuleReader } from "../src/modules/documents/domain/extraction/po-rule-reader.js";
import { PdfReaderProcess } from "../src/modules/documents/reader/pdf-reader-process.js";
import { TextLayerIndexer } from "../src/modules/documents/domain/text-layer-indexer.js";

/**
 * Reads a PO PDF the way the Mock AI does in the app: the text layer, the
 * prompt's text, the rule reader, and the assembler of ADR 0078. It needs no
 * key, no network and no stack, so the CI run can use it (ADR 0093).
 */
export class MockExtractor {
  private readonly reader = new PdfReaderProcess(READER_SETTINGS);

  async extract(pdfPath: string): Promise<GivenField[]> {
    const bytes = new Uint8Array(readFileSync(pdfPath));
    const result = await this.reader.read(bytes);
    if (result.kind !== "read") {
      throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
    }
    const pages = new TextLayerIndexer().index(result.pages);
    const shown = new PoPromptRenderer().render(pages);
    if (!shown.ok) throw new Error(`not rendered: ${shown.reason}`);
    const answer = new PoRuleReader().read(
      new PoPromptParser().parse(shown.text),
    );
    const outcome = new PoExtractionAssembler().assemble(answer, pages);
    if (!outcome.ok) throw new Error(`not assembled: ${outcome.reason}`);
    return outcome.fields.map((f) => ({
      id: f.id,
      value: f.value,
      confidence: f.confidence,
    }));
  }
}
