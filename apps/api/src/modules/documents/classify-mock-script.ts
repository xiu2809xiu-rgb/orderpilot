import {
  mockJson,
  mockText,
  type MockScript,
} from "../ai/providers/mock-scripts.js";
import { CLASSIFY_DOCUMENT_LABEL } from "./domain/extraction/classify-prompt.js";
import { PoPromptParser } from "./domain/extraction/po-prompt-parser.js";
import { TitleRuleReader } from "./domain/extraction/title-rule-reader.js";

/**
 * What the mock says when it cannot find the document in the request. It is
 * not JSON on purpose: the gateway then reports an answer that is not valid,
 * and the mock never makes one up (ADR 0059).
 */
export const CLASSIFY_NO_DOCUMENT =
  "The Mock AI could not find the document to classify in this request.";

/**
 * The Mock AI's answer for `classify-document`: it reads the pages a model
 * would be shown, by fixed rules (A-1, ADR 0095). It finds the fenced block of
 * the document, reads it back into rows and pieces, and answers in the shape
 * of a model's answer. No file name, order or earlier answer reaches it.
 */
export const classifyMockScript: MockScript = (context) => {
  const parser = new PoPromptParser();
  const block = parser.blockOf(context.userText, CLASSIFY_DOCUMENT_LABEL);
  if (block === null) return mockText(CLASSIFY_NO_DOCUMENT);
  try {
    return mockJson(new TitleRuleReader().read(parser.parse(block)));
  } catch (error) {
    // A line the renderer never writes: say so in words, never in a value.
    if (error instanceof RangeError) return mockText(CLASSIFY_NO_DOCUMENT);
    throw error;
  }
};
