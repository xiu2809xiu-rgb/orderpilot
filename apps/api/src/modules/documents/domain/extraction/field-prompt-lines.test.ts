import { describe, expect, it } from "vitest";
import {
  CONTINUATION_LINE,
  DATA_BLOCK_LINE,
  fieldAnswerLines,
  lineLimitLine,
} from "./field-prompt-lines.js";
import { CLASSIFY_DOCUMENT_INSTRUCTIONS } from "./classify-prompt.js";
import { EXTRACT_PO_INSTRUCTIONS } from "./po-prompt.js";

describe("the lines every field prompt shares", () => {
  it("names the paper in one place only", () => {
    const po = fieldAnswerLines("the PO");
    const other = fieldAnswerLines("the document");
    expect(po).toHaveLength(5);
    expect(po[0]).toContain("printed on the PO,");
    expect(other[0]).toContain("printed on the document,");
    expect(po.slice(1)).toEqual(other.slice(1));
  });

  it("states the line limit with the paper's name", () => {
    expect(lineLimitLine("PO", 40)).toBe(
      '- Return at most 40 lines. If the PO has more, return no lines and the warning "too_many_lines".',
    );
    expect(lineLimitLine("document", 30)).toContain("If the document has more");
  });

  it("is what the PO and type prompts spread, word for word", () => {
    for (const line of [
      ...fieldAnswerLines("the PO"),
      CONTINUATION_LINE,
      lineLimitLine("PO", 40),
      DATA_BLOCK_LINE,
    ]) {
      expect(EXTRACT_PO_INSTRUCTIONS).toContain(line);
    }
    expect(CLASSIFY_DOCUMENT_INSTRUCTIONS).toContain(DATA_BLOCK_LINE);
  });
});
