import type { JsonValue } from "../ai/domain/llm-provider.js";
import {
  mockJson,
  mockText,
  type MockScript,
} from "../ai/providers/mock-scripts.js";
import { INVOICE_DOCUMENT_LABEL } from "./domain/extraction/invoice-prompt.js";
import { invoiceAnswerToWire } from "./domain/extraction/invoice-wire-schema.js";
import { PACKING_LIST_DOCUMENT_LABEL } from "./domain/extraction/packing-list-prompt.js";
import { PI_DOCUMENT_LABEL } from "./domain/extraction/pi-prompt.js";
import { piAnswerToWire } from "./domain/extraction/pi-wire-schema.js";
import { PricedRuleReader } from "./domain/extraction/priced-rule-reader.js";
import { PackingListRuleReader } from "./domain/extraction/packing-list-rule-reader.js";
import { packingListAnswerToWire } from "./domain/extraction/packing-list-wire-schema.js";
import { PoPromptParser } from "./domain/extraction/po-prompt-parser.js";
import { PO_RULE_NO_DOCUMENT } from "./po-rule-mock-script.js";

// The Mock AI's answers for the fields of a packing list, a PI and an invoice
// (A-2, ADR 0096). Each finds the one fenced block with its label, reads it
// back with the parser that is the renderer's inverse, reads it with its
// type's rule reader and answers in the shape of a model's answer. Its only
// input is the request: no file name, order or earlier answer reaches it.

/**
 * `reader` is given the pages of the one block. No block, two blocks, or a
 * line the renderer never writes answers text that is not JSON, so the gateway
 * reports an invalid answer: the mock never makes one up (ADR 0059).
 */
function scriptFor(
  label: string,
  read: (pages: ReturnType<PoPromptParser["parse"]>) => JsonValue,
): MockScript {
  return (context) => {
    const parser = new PoPromptParser();
    const block = parser.blockOf(context.userText, label);
    if (block === null) return mockText(PO_RULE_NO_DOCUMENT);
    try {
      return mockJson(read(parser.parse(block)));
    } catch (error) {
      if (error instanceof RangeError) return mockText(PO_RULE_NO_DOCUMENT);
      throw error;
    }
  };
}

/** The Mock AI's answer for `extract-packing-list`. */
export const packingListRuleMockScript: MockScript = scriptFor(
  PACKING_LIST_DOCUMENT_LABEL,
  (pages) => packingListAnswerToWire(new PackingListRuleReader().read(pages)),
);

/** The Mock AI's answer for `extract-pi`. */
export const piRuleMockScript: MockScript = scriptFor(
  PI_DOCUMENT_LABEL,
  (pages) => piAnswerToWire(new PricedRuleReader().readPi(pages)),
);

/** The Mock AI's answer for `extract-invoice`. */
export const invoiceRuleMockScript: MockScript = scriptFor(
  INVOICE_DOCUMENT_LABEL,
  (pages) => invoiceAnswerToWire(new PricedRuleReader().readInvoice(pages)),
);
