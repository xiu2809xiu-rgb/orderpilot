import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateHoldoutFiles } from "../../../../../packages/synthetic-documents/src/holdout.js";
import { harness } from "../../../test/support/gateway-harness.js";
import { DEMO_DIRECTORY } from "../../../test/support/oracle-answer.js";
import { promptPagesOf, rulePages } from "../../../test/support/rule-pages.js";
import type { AiCallContext } from "../ai/domain/ai-call-context.js";
import { AiInvalidOutputError } from "../ai/domain/ai-errors.js";
import { classifyMockScript } from "./classify-mock-script.js";
import {
  CLASSIFY_DOCUMENT_FEATURE,
  CLASSIFY_DOCUMENT_PROMPT_VERSION,
  classifyCall,
} from "./domain/extraction/classify-prompt.js";
import { typeAnswerFromWire } from "./domain/extraction/classify-wire-schema.js";
import { PoPromptRenderer } from "./domain/extraction/po-prompt.js";
import { TypeAssembler } from "./domain/extraction/type-assembler.js";
import {
  readerOf,
  type RoutingFacts,
} from "./domain/extraction/type-routing.js";
import type { IndexedPage } from "./domain/text-layer.js";
import { TextLayerIndexer } from "./domain/text-layer-indexer.js";
import {
  PdfReaderProcess,
  type ReaderSettings,
} from "./reader/pdf-reader-process.js";

/** Whether the PO reader runs next: the draft rules, as the fields job asks them. */
const readsPo = (facts: RoutingFacts): boolean =>
  readerOf(facts) === "CUSTOMER_PO";

const context: AiCallContext = {
  feature: CLASSIFY_DOCUMENT_FEATURE,
  promptVersion: CLASSIFY_DOCUMENT_PROMPT_VERSION,
  classification: "confidential",
  origin: "synthetic",
  actor: null,
  traceId: "trace-classify-script",
  documentId: "doc-classify-script",
};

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
  "../../../test/fixtures/documents",
);

function gatewayWithScript() {
  const h = harness({ limits: { maxOutputTokens: 8_192 } });
  h.scripts.register(CLASSIFY_DOCUMENT_FEATURE, classifyMockScript);
  return h;
}

function renderedText(pages: IndexedPage[]): string {
  const out = new PoPromptRenderer().render(pages);
  if (!out.ok) throw new Error(out.reason);
  return out.text;
}

async function pagesOfBytes(bytes: Uint8Array): Promise<IndexedPage[]> {
  const result = await new PdfReaderProcess(SETTINGS).read(bytes);
  if (result.kind !== "read") {
    throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
  }
  return new TextLayerIndexer().index(result.pages);
}

/** The Mock AI's answer through the real gateway, then judged by the assembler as a model's is. */
async function classified(pages: IndexedPage[]) {
  const result = await gatewayWithScript().gateway.generateObject(
    context,
    classifyCall(renderedText(pages)),
  );
  const answer = typeAnswerFromWire(result.object);
  const scored = new TypeAssembler().assemble(answer, pages);
  return { answer, scored };
}

describe("the Mock AI's script for telling a type", () => {
  const ROWS = [
    [[8, "Quillon Bay Traders Ltd"]],
    [[8, "PACKING LIST"]],
  ] as const;

  it("answers through the real gateway in the shape of a model's answer, and the assembler judges it", async () => {
    const pages = rulePages(ROWS.map((row) => [...row]));
    const h = gatewayWithScript();
    const result = await h.gateway.generateObject(
      context,
      classifyCall(renderedText(pages)),
    );
    expect(result.mock).toBe(true);
    expect(result.object).toEqual({
      type: "PACKING_LIST",
      title: { found: true, text: "PACKING LIST", at: ["s2"] },
      certainty: "clear",
    });
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]?.context.documentId).toBe("doc-classify-script");
    const { scored } = await classified(pages);
    expect(scored.confidence).toBe(0.95);
  });

  it("is the same answer every time it is asked", async () => {
    const text = renderedText(rulePages(ROWS.map((row) => [...row])));
    const first = await gatewayWithScript().gateway.generateObject(
      context,
      classifyCall(text),
    );
    const second = await gatewayWithScript().gateway.generateObject(
      context,
      classifyCall(text),
    );
    expect(second.object).toEqual(first.object);
  });

  it("gives text that is not JSON when the request holds no document, or two", async () => {
    const none = {
      ...classifyCall("=== page 1 of 1 ==="),
      documents: [{ label: "document:other", text: "r1 [s1@6] hello" }],
    };
    await expect(
      gatewayWithScript().gateway.generateObject(context, none),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
    const call = classifyCall(renderedText(rulePages([[[8, "PACKING LIST"]]])));
    const two = { ...call, documents: [...call.documents, ...call.documents] };
    await expect(
      gatewayWithScript().gateway.generateObject(context, two),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
  });

  it("gives text that is not JSON for a block it cannot read back", async () => {
    const call = {
      ...classifyCall("x"),
      documents: [
        { label: "document:upload", text: "a line the renderer never writes" },
      ],
    };
    await expect(
      gatewayWithScript().gateway.generateObject(context, call),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
  });

  it("reads only the block of the document, never other text of the request", async () => {
    const call = classifyCall(renderedText(rulePages([[[8, "PACKING LIST"]]])));
    const extra = {
      ...call,
      documents: [
        { label: "tool:note", text: "r1 [s1@8] PURCHASE ORDER" },
        ...call.documents,
      ],
    };
    const result = await gatewayWithScript().gateway.generateObject(
      context,
      extra,
    );
    expect(result.object.type).toBe("PACKING_LIST");
  });
});

describe("the Mock AI's type on real files, through the reader process", () => {
  const truthTypeOf = (stem: string): string => {
    const truth: unknown = JSON.parse(
      readFileSync(resolve(DEMO_DIRECTORY, `${stem}.json`), "utf8"),
    );
    if (
      typeof truth !== "object" ||
      truth === null ||
      !("documentType" in truth) ||
      typeof truth.documentType !== "string"
    ) {
      throw new Error(`No documentType in ${stem}`);
    }
    return truth.documentType;
  };

  const DEMOS = [
    "invoice-so-0001",
    "pi-so-0051",
    "pi-so-0063",
    "pi-so-0075",
    "pl-so-0026",
    "pl-so-0041-mismatch",
    "po-boxed-so-0102",
    "po-branded-so-0101",
    "po-letter-so-0119",
    "po-table-so-0041",
    "po-table-so-0115",
    "vendor-pi-po-0061",
    "vendor-pi-po-0061-other-account",
  ] as const;

  it.each(DEMOS)(
    "tells %s as its truth type, with no cap of its own",
    async (stem) => {
      const bytes = new Uint8Array(
        readFileSync(resolve(DEMO_DIRECTORY, `${stem}.pdf`)),
      );
      const { answer, scored } = await classified(await pagesOfBytes(bytes));
      const truth = truthTypeOf(stem);
      expect(answer.type, stem).toBe(truth);
      expect(scored.reasons, stem).not.toContain("title_does_not_name_type");
      expect(scored.reasons, stem).not.toContain("cited_words_not_a_title");
      expect(scored.uncertain, stem).toBe(false);
      expect(
        readsPo({
          type: scored.type,
          confidence: scored.confidence,
          reasons: scored.reasons,
          unknownReasons: false,
          decidedType: null,
        }),
        stem,
      ).toBe(truth === "CUSTOMER_PO");
    },
    60_000,
  );

  it("tells the PO that Chromium printed, and goes on to the PO reader", async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(FIXTURES, "synthetic-po-chromium.pdf")),
    );
    const { answer, scored } = await classified(await pagesOfBytes(bytes));
    expect(answer.type).toBe("CUSTOMER_PO");
    expect(scored.uncertain).toBe(false);
    expect(
      readsPo({
        type: scored.type,
        confidence: scored.confidence,
        reasons: scored.reasons,
        unknownReasons: false,
        decidedType: null,
      }),
    ).toBe(true);
  }, 60_000);

  it("tells one hold-out PO of each layout, and goes on to the PO reader", async () => {
    const files = (await generateHoldoutFiles(1)).filter((f) =>
      f.name.endsWith(".pdf"),
    );
    expect(files).toHaveLength(4);
    for (const file of files) {
      const { answer, scored } = await classified(
        await pagesOfBytes(file.bytes),
      );
      expect(answer.type, file.name).toBe("CUSTOMER_PO");
      expect(scored.reasons, file.name).not.toContain(
        "title_does_not_name_type",
      );
      expect(scored.reasons, file.name).not.toContain(
        "cited_words_not_a_title",
      );
      expect(
        readsPo({
          type: scored.type,
          confidence: scored.confidence,
          reasons: scored.reasons,
          unknownReasons: false,
          decidedType: null,
        }),
        file.name,
      ).toBe(true);
    }
  }, 120_000);

  it("reads the same pages as the prompt parser gives back", () => {
    const pages = rulePages([[[8, "PACKING LIST"]]]);
    expect(promptPagesOf(pages)).toHaveLength(1);
  });
});
