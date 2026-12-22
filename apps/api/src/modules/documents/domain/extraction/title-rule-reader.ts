import type { ClassifyWireAnswer } from "./classify-wire-schema.js";
import type { PromptPage } from "./po-prompt-parser.js";
import { titleOf } from "./type-words.js";

// The Mock AI tells a document's type by rules (A-1, ADR 0095). It is given
// what a model is given: the pieces of the pages, each with its row, its left
// edge and its text. It looks nothing up, so no file name, order or earlier
// answer can steer it, and it answers in the shape of a model's answer: the
// assembler judges the citation exactly as it judges a model's, with the same
// title test, so a title this reader cites is never capped by it.

const NOT_FOUND: ClassifyWireAnswer = {
  type: "OTHER",
  title: { found: false, text: "", at: [] },
  certainty: "unsure",
};

export class TitleRuleReader {
  /**
   * The first title in reading order decides. Reading order is the pages first
   * to last, the rows top to bottom, and the pieces of a row by id. A hidden
   * piece is skipped: nobody sees it, so it shows no type. A sentence that
   * names a type ("Quote our PO number on the packing list...") is not a
   * title, so it never decides.
   */
  read(pages: readonly PromptPage[]): ClassifyWireAnswer {
    const ordered = [...pages].sort((a, b) => a.pageNo - b.pageNo);
    for (const page of ordered) {
      const rows = [...page.rows].sort((a, b) => a.row - b.row);
      for (const row of rows) {
        const pieces = [...row.segments].sort(
          (a, b) => numberOf(a.id) - numberOf(b.id),
        );
        for (const piece of pieces) {
          if (piece.hidden) continue;
          const type = titleOf(piece.text);
          if (type === null) continue;
          return {
            type,
            title: { found: true, text: piece.text, at: [piece.id] },
            // A title on a later page is a judgement from what the paper holds.
            certainty:
              type === "OTHER" || page.pageNo === 1 ? "clear" : "probable",
          };
        }
      }
    }
    return NOT_FOUND;
  }
}

/** The ids are "s" and a number: compared as numbers, so s10 follows s9. */
function numberOf(id: string): number {
  return Number(id.slice(1));
}
