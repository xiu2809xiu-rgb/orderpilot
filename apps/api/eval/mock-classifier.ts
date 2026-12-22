import { readFileSync } from "node:fs";
import type {
  ClassifiedDocumentType,
  DocumentTypeReason,
} from "@orderpilot/shared";
import { READER_SETTINGS } from "./eval-settings.js";
import {
  classifyWireAnswerSchema,
  typeAnswerFromWire,
} from "../src/modules/documents/domain/extraction/classify-wire-schema.js";
import { PoPromptParser } from "../src/modules/documents/domain/extraction/po-prompt-parser.js";
import { PoPromptRenderer } from "../src/modules/documents/domain/extraction/po-prompt.js";
import { TitleRuleReader } from "../src/modules/documents/domain/extraction/title-rule-reader.js";
import { TypeAssembler } from "../src/modules/documents/domain/extraction/type-assembler.js";
import { TextLayerIndexer } from "../src/modules/documents/domain/text-layer-indexer.js";
import { PdfReaderProcess } from "../src/modules/documents/reader/pdf-reader-process.js";

/** What the Mock AI's rules and the assembler say of one document's type. */
export interface TypeReading {
  readonly type: ClassifiedDocumentType;
  readonly confidence: number;
  readonly uncertain: boolean;
  readonly reasons: readonly DocumentTypeReason[];
}

/**
 * Tells a PDF's type the way the Mock AI does in the app: the text layer, the
 * prompt's text, the title rules, and the assembler of ADR 0095. It takes the
 * bytes of the file and nothing else, so a file name or a metadata title can
 * never help it (the reader asks pdf.js for the text of each page only,
 * reader/pdf-page-text.mjs:201). It skips the gateway's fence and schema: the
 * answer is still parsed with the same schema, and a test sets this class
 * beside the app's own script on every case (ADR 0097).
 *
 * A read that fails throws. It is never answered as OTHER, because a document
 * the reader could not read is an error for the gate, not a type.
 */
export class MockClassifier {
  private readonly reader = new PdfReaderProcess(READER_SETTINGS);

  async classify(pdfPath: string): Promise<TypeReading> {
    const bytes = new Uint8Array(readFileSync(pdfPath));
    const result = await this.reader.read(bytes);
    if (result.kind !== "read") {
      throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
    }
    const pages = new TextLayerIndexer().index(result.pages);
    const shown = new PoPromptRenderer().render(pages);
    if (!shown.ok) throw new Error(`not rendered: ${shown.reason}`);
    const wire = classifyWireAnswerSchema.parse(
      new TitleRuleReader().read(new PoPromptParser().parse(shown.text)),
    );
    const scored = new TypeAssembler().assemble(
      typeAnswerFromWire(wire),
      pages,
    );
    return {
      type: scored.type,
      confidence: scored.confidence,
      uncertain: scored.uncertain,
      reasons: scored.reasons,
    };
  }
}
