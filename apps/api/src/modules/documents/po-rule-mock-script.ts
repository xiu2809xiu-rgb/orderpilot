import {
  mockJson,
  mockText,
  type MockScript,
} from "../ai/providers/mock-scripts.js";
import { PoPromptParser } from "./domain/extraction/po-prompt-parser.js";
import { PO_DOCUMENT_LABEL } from "./domain/extraction/po-prompt.js";
import { poAnswerToWire } from "./domain/extraction/po-wire-schema.js";
import { PoRuleReader } from "./domain/extraction/po-rule-reader.js";

/**
 * What the mock says when it cannot find the document in the request. It is
 * not JSON on purpose: the gateway then reports an answer that is not valid,
 * and the mock never makes one up (ADR 0059).
 */
export const PO_RULE_NO_DOCUMENT =
  "The Mock AI could not find the document to read in this request.";

/**
 * The Mock AI's answer for `extract-po`: it reads the pages a model would be
 * shown, by fixed rules (ADR 0078). It finds the fenced block of the document,
 * reads it back into rows and pieces with the parser that is the renderer's
 * inverse, and answers in the shape of a model's answer. It looks nothing up:
 * no file name, no order and no earlier answer reach it.
 */
export const poRuleMockScript: MockScript = (context) => {
  const parser = new PoPromptParser();
  const block = parser.blockOf(context.userText, PO_DOCUMENT_LABEL);
  if (block === null) return mockText(PO_RULE_NO_DOCUMENT);
  try {
    return mockJson(
      poAnswerToWire(new PoRuleReader().read(parser.parse(block))),
    );
  } catch (error) {
    // A line the renderer never writes: say so in words, never in a value.
    if (error instanceof RangeError) return mockText(PO_RULE_NO_DOCUMENT);
    throw error;
  }
};
