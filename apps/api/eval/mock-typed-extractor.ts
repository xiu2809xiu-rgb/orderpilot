import { readFileSync } from "node:fs";
import type { GivenField } from "./accuracy-scorer.js";
import { READER_SETTINGS } from "./eval-settings.js";
import type { TypedFieldType } from "./typed-fields-catalogue.js";
import { PackingListRuleReader } from "../src/modules/documents/domain/extraction/packing-list-rule-reader.js";
import { PackingListExtractionAssembler } from "../src/modules/documents/domain/extraction/packing-list-extraction.js";
import { InvoiceExtractionAssembler } from "../src/modules/documents/domain/extraction/invoice-extraction.js";
import { PiExtractionAssembler } from "../src/modules/documents/domain/extraction/pi-extraction.js";
import { PoPromptParser } from "../src/modules/documents/domain/extraction/po-prompt-parser.js";
import { PoPromptRenderer } from "../src/modules/documents/domain/extraction/po-prompt.js";
import { PricedRuleReader } from "../src/modules/documents/domain/extraction/priced-rule-reader.js";
import type { FieldsOutcome } from "../src/modules/documents/domain/extraction/fields-assembler.js";
import { PdfReaderProcess } from "../src/modules/documents/reader/pdf-reader-process.js";
import { TextLayerIndexer } from "../src/modules/documents/domain/text-layer-indexer.js";

/**
 * Reads a PI, an invoice or a packing list PDF the way the Mock AI does in the
 * app, as MockExtractor does for a PO: the text layer, the prompt's text, the
 * type's rule reader and the type's assembler (ADR 0096). It leaves out the wire
 * round trip, which is the identity on an answer, and the parity test pins that
 * against the app's own script path. The first steps repeat MockExtractor's on
 * purpose: that file is not edited, so the PO path cannot move.
 */
export class MockTypedExtractor {
  private readonly reader = new PdfReaderProcess(READER_SETTINGS);

  async extract(pdfPath: string, type: TypedFieldType): Promise<GivenField[]> {
    const bytes = new Uint8Array(readFileSync(pdfPath));
    const result = await this.reader.read(bytes);
    if (result.kind !== "read") {
      throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
    }
    const pages = new TextLayerIndexer().index(result.pages);
    const shown = new PoPromptRenderer().render(pages);
    if (!shown.ok) throw new Error(`not rendered: ${shown.reason}`);
    const parsed = new PoPromptParser().parse(shown.text);
    const outcome = this.assemble(type, parsed, pages);
    if (!outcome.ok) throw new Error(`not assembled: ${outcome.reason}`);
    return outcome.fields.map((f) => ({
      id: f.id,
      value: f.value,
      confidence: f.confidence,
    }));
  }

  private assemble(
    type: TypedFieldType,
    parsed: ReturnType<PoPromptParser["parse"]>,
    pages: ReturnType<TextLayerIndexer["index"]>,
  ): FieldsOutcome {
    switch (type) {
      case "PROFORMA_INVOICE":
        return new PiExtractionAssembler().assemble(
          new PricedRuleReader().readPi(parsed),
          pages,
        );
      case "SALES_INVOICE":
        return new InvoiceExtractionAssembler().assemble(
          new PricedRuleReader().readInvoice(parsed),
          pages,
        );
      case "PACKING_LIST":
        return new PackingListExtractionAssembler().assemble(
          new PackingListRuleReader().read(parsed),
          pages,
        );
    }
  }
}
