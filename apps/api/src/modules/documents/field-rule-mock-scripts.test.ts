import { describe, expect, it } from "vitest";
import { harness } from "../../../test/support/gateway-harness.js";
import {
  rulePages,
  type RuleRowSpec,
} from "../../../test/support/rule-pages.js";
import type { AiCallContext } from "../ai/domain/ai-call-context.js";
import { AiInvalidOutputError } from "../ai/domain/ai-errors.js";
import { PackingListExtractionAssembler } from "./domain/extraction/packing-list-extraction.js";
import {
  EXTRACT_PACKING_LIST_FEATURE,
  EXTRACT_PACKING_LIST_PROMPT_VERSION,
  packingListExtractionCall,
} from "./domain/extraction/packing-list-prompt.js";
import { PackingListRuleReader } from "./domain/extraction/packing-list-rule-reader.js";
import { packingListAnswerFromWire } from "./domain/extraction/packing-list-wire-schema.js";
import { PoPromptParser } from "./domain/extraction/po-prompt-parser.js";
import { PoPromptRenderer } from "./domain/extraction/po-prompt.js";
import { InvoiceExtractionAssembler } from "./domain/extraction/invoice-extraction.js";
import {
  EXTRACT_INVOICE_FEATURE,
  EXTRACT_INVOICE_PROMPT_VERSION,
  invoiceExtractionCall,
} from "./domain/extraction/invoice-prompt.js";
import { invoiceAnswerFromWire } from "./domain/extraction/invoice-wire-schema.js";
import { PiExtractionAssembler } from "./domain/extraction/pi-extraction.js";
import {
  EXTRACT_PI_FEATURE,
  EXTRACT_PI_PROMPT_VERSION,
  piExtractionCall,
} from "./domain/extraction/pi-prompt.js";
import { piAnswerFromWire } from "./domain/extraction/pi-wire-schema.js";
import { PricedRuleReader } from "./domain/extraction/priced-rule-reader.js";
import {
  invoiceRuleMockScript,
  packingListRuleMockScript,
  piRuleMockScript,
} from "./field-rule-mock-scripts.js";

const context: AiCallContext = {
  feature: EXTRACT_PACKING_LIST_FEATURE,
  promptVersion: EXTRACT_PACKING_LIST_PROMPT_VERSION,
  classification: "confidential",
  origin: "synthetic",
  actor: null,
  traceId: "trace-packing-list-script",
  documentId: "doc-packing-list-script",
};

const ROWS: RuleRowSpec[] = [
  [[8, "Quillon Bay Traders Ltd"]],
  [[8, "Packing List No.: PL-1001"]],
  [[8, "PO No.: QB-1001"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Cartons"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "1"],
  ],
  [
    [6, "QB-B"],
    [30, "Another thing"],
    [62, "3"],
    [72, "1"],
  ],
  [
    [50, "Total quantity"],
    [86, "5"],
  ],
];

function gatewayWithScript() {
  const h = harness({ limits: { maxOutputTokens: 8_192 } });
  h.scripts.register(EXTRACT_PACKING_LIST_FEATURE, packingListRuleMockScript);
  return h;
}

/** The rendered text of pages, as the call carries it. */
function renderedText(pages: ReturnType<typeof rulePages>): string {
  const out = new PoPromptRenderer().render(pages);
  if (!out.ok) throw new Error(out.reason);
  return out.text;
}

describe("the Mock AI's script for reading a packing list", () => {
  it("answers through the real gateway in the shape of a model's answer, and the assembler judges it", async () => {
    const pages = rulePages(ROWS);
    const h = gatewayWithScript();
    const result = await h.gateway.generateObject(
      context,
      packingListExtractionCall(renderedText(pages)),
    );
    expect(result.mock).toBe(true);
    const answer = packingListAnswerFromWire(result.object);
    expect(answer).toEqual(
      new PackingListRuleReader().read(
        new PoPromptParser().parse(renderedText(pages)),
      ),
    );
    expect(answer.header.packingListNumber?.text).toBe("PL-1001");
    const outcome = new PackingListExtractionAssembler().assemble(
      answer,
      pages,
    );
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.fields.find((f) => f.id === "totalQuantity")?.value).toBe(
      "5",
    );
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]?.context.feature).toBe("extract-packing-list");
    expect(h.rows[0]?.status).toBe("ok");
  });

  it("is the same answer every time it is asked", async () => {
    const text = renderedText(rulePages(ROWS));
    const first = await gatewayWithScript().gateway.generateObject(
      context,
      packingListExtractionCall(text),
    );
    const second = await gatewayWithScript().gateway.generateObject(
      context,
      packingListExtractionCall(text),
    );
    expect(second.object).toEqual(first.object);
  });

  it("gives text that is not JSON when the request holds no block of its label, or two", async () => {
    const none = {
      ...packingListExtractionCall("=== page 1 of 1 ==="),
      documents: [{ label: "document:po", text: "r1 [s1@6] hello" }],
    };
    await expect(
      gatewayWithScript().gateway.generateObject(context, none),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
    const call = packingListExtractionCall(renderedText(rulePages(ROWS)));
    const two = { ...call, documents: [...call.documents, ...call.documents] };
    await expect(
      gatewayWithScript().gateway.generateObject(context, two),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
  });

  it("gives text that is not JSON for a block it cannot read back", async () => {
    const call = {
      ...packingListExtractionCall("x"),
      documents: [
        {
          label: "document:packing-list",
          text: "a line the renderer never writes",
        },
      ],
    };
    await expect(
      gatewayWithScript().gateway.generateObject(context, call),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
  });

  it("reads only the block of its own label, never other text of the request", async () => {
    const call = packingListExtractionCall(renderedText(rulePages(ROWS)));
    const extra = {
      ...call,
      documents: [
        { label: "tool:note", text: "r1 [s1@8] PO No.: HACK-0000" },
        ...call.documents,
      ],
    };
    const result = await gatewayWithScript().gateway.generateObject(
      context,
      extra,
    );
    expect(packingListAnswerFromWire(result.object).header.poNumber?.text).toBe(
      "QB-1001",
    );
  });
});

const PRICED_ROWS: RuleRowSpec[] = [
  [[8, "Quillon Bay Traders Ltd"]],
  [[8, "PI No.: PI-1001"]],
  [[8, "PO No.: QB-1001"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Unit price"],
    [86, "Amount"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "5.00"],
    [86, "10.00"],
  ],
  [
    [60, "Total (USD)"],
    [86, "10.00"],
  ],
  [
    [60, "Due now (30%)"],
    [86, "3.00"],
  ],
  [
    [60, "Balance before shipment"],
    [86, "7.00"],
  ],
  [[8, "Beneficiary"]],
  [[8, "Account number"]],
  [[8, "0000 1111 2222"]],
];

const withNumber = (label: string): RuleRowSpec[] =>
  PRICED_ROWS.map((row, at) => (at === 1 ? [[8, label]] : row));

describe("the Mock AI's script for reading a PI", () => {
  const callContext: AiCallContext = {
    ...context,
    feature: EXTRACT_PI_FEATURE,
    promptVersion: EXTRACT_PI_PROMPT_VERSION,
    documentId: "doc-pi-script",
  };
  const gateway = () => {
    const h = harness({ limits: { maxOutputTokens: 8_192 } });
    h.scripts.register(EXTRACT_PI_FEATURE, piRuleMockScript);
    return h;
  };

  it("answers through the real gateway in the shape of a model's answer, and the assembler judges it", async () => {
    const pages = rulePages(PRICED_ROWS);
    const h = gateway();
    const result = await h.gateway.generateObject(
      callContext,
      piExtractionCall(renderedText(pages)),
    );
    expect(result.mock).toBe(true);
    const answer = piAnswerFromWire(result.object);
    expect(answer).toEqual(
      new PricedRuleReader().readPi(
        new PoPromptParser().parse(renderedText(pages)),
      ),
    );
    expect(answer.header.piNumber?.text).toBe("PI-1001");
    const outcome = new PiExtractionAssembler().assemble(answer, pages);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.fields.find((f) => f.id === "amountDue")?.value).toBe(
      "3.00",
    );
    expect(outcome.fields.some((f) => f.value === "0000 1111 2222")).toBe(
      false,
    );
    expect(h.rows[0]?.context.feature).toBe("extract-pi");
    expect(h.rows[0]?.status).toBe("ok");
  });

  it("gives text that is not JSON when the request holds no block of its label, or two, or one it cannot read back", async () => {
    const none = {
      ...piExtractionCall("x"),
      documents: [{ label: "document:po", text: "r1 [s1@6] hello" }],
    };
    await expect(
      gateway().gateway.generateObject(callContext, none),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
    const call = piExtractionCall(renderedText(rulePages(PRICED_ROWS)));
    const two = { ...call, documents: [...call.documents, ...call.documents] };
    await expect(
      gateway().gateway.generateObject(callContext, two),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
    const unreadable = {
      ...call,
      documents: [
        { label: "document:pi", text: "a line the renderer never writes" },
      ],
    };
    await expect(
      gateway().gateway.generateObject(callContext, unreadable),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
  });
});

describe("the Mock AI's script for reading an invoice", () => {
  const callContext: AiCallContext = {
    ...context,
    feature: EXTRACT_INVOICE_FEATURE,
    promptVersion: EXTRACT_INVOICE_PROMPT_VERSION,
    documentId: "doc-invoice-script",
  };
  const gateway = () => {
    const h = harness({ limits: { maxOutputTokens: 8_192 } });
    h.scripts.register(EXTRACT_INVOICE_FEATURE, invoiceRuleMockScript);
    return h;
  };

  it("answers in the shape of a model's answer, and the assembler judges it", async () => {
    const pages = rulePages(withNumber("Invoice No.: INV-1001"));
    const h = gateway();
    const result = await h.gateway.generateObject(
      callContext,
      invoiceExtractionCall(renderedText(pages)),
    );
    const answer = invoiceAnswerFromWire(result.object);
    expect(answer).toEqual(
      new PricedRuleReader().readInvoice(
        new PoPromptParser().parse(renderedText(pages)),
      ),
    );
    expect(answer.header.invoiceNumber?.text).toBe("INV-1001");
    const outcome = new InvoiceExtractionAssembler().assemble(answer, pages);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.fields.find((f) => f.id === "total")?.value).toBe("10.00");
    expect(h.rows[0]?.context.feature).toBe("extract-invoice");
  });

  it("reads only the block of its own label, never other text of the request", async () => {
    const call = invoiceExtractionCall(
      renderedText(rulePages(withNumber("Invoice No.: INV-1001"))),
    );
    const extra = {
      ...call,
      documents: [
        { label: "tool:note", text: "r1 [s1@8] PO No.: HACK-0000" },
        ...call.documents,
      ],
    };
    const result = await gateway().gateway.generateObject(callContext, extra);
    expect(invoiceAnswerFromWire(result.object).header.poNumber?.text).toBe(
      "QB-1001",
    );
  });
});
