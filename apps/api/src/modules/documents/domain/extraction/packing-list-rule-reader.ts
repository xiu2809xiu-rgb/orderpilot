import type { DocumentValueKind } from "@orderpilot/shared";
import { PACKING_LIST_VOCABULARY } from "./packing-list-rule-words.js";
import type { PackingListModelAnswer } from "./packing-list-wire-schema.js";
import type { ModelCell } from "./po-model-schema.js";
import type { PromptPage } from "./po-prompt-parser.js";
import { oneOf, ValueFinder, type Candidate } from "./po-rule-finder.js";
import { LabelMatcher, RuleBoard } from "./po-rule-pieces.js";
import {
  PoRuleTable,
  type TableCell,
  type TableLine,
  type TableResult,
} from "./po-rule-table.js";
import type { LabelTarget } from "./po-rule-words.js";
import { PartyRules } from "./rule-parties.js";

// The Mock AI reads a packing list by rules (A-2, ADR 0096), as the PO's rule
// reader reads a PO: it is given what a model is given, looks nothing up, and
// answers in the shape of a model's answer, and the assembler reads each value
// again from the page. It reads no price and no currency, because a packing
// list prints none, and no carton or weight, which are not fields.

const cellOf = (found: Candidate | null): ModelCell =>
  found === null
    ? null
    : { text: found.text, at: [...found.ids], certainty: found.certainty };

const tableCell = (cell: TableCell | null): ModelCell =>
  cell === null
    ? null
    : { text: cell.text, at: [...cell.ids], certainty: cell.certainty };

const lineOf = (line: TableLine) => ({
  partNumber: tableCell(line.part),
  description: tableCell(line.description),
  quantity: tableCell(line.quantity),
});

export class PackingListRuleReader {
  private readonly parties = new PartyRules();

  read(pages: readonly PromptPage[]): PackingListModelAnswer {
    const board = new RuleBoard(pages);
    const labels = new LabelMatcher(board, PACKING_LIST_VOCABULARY);
    const table = new PoRuleTable(
      board,
      labels,
      PACKING_LIST_VOCABULARY,
    ).find();
    const finder = new ValueFinder(
      board,
      labels,
      (page, row) =>
        table.ranges.some(
          (r) => r.page === page && row >= r.from && row <= r.to,
        ),
      this.topOf(table),
      PACKING_LIST_VOCABULARY,
    );
    const scalar = (target: LabelTarget, kind: DocumentValueKind): ModelCell =>
      cellOf(oneOf(finder.scalar(target, kind)));
    return {
      header: {
        packingListNumber: scalar("packingListNumber", "text"),
        packingListDate: scalar("packingListDate", "date"),
        poNumber: scalar("poNumber", "text"),
        customerName: cellOf(
          this.parties.customerOf(finder, board, labels, table),
        ),
        shipTo: cellOf(oneOf(finder.address("shipTo"))),
      },
      lines: table.lines.map(lineOf),
      totals: { totalQuantity: scalar("totalQuantity", "quantity") },
      warnings: this.warningsOf(table),
    };
  }

  private topOf(table: TableResult) {
    const [first] = table.ranges;
    return first === undefined ? null : { page: first.page, row: first.from };
  }

  private warningsOf(
    table: TableResult,
  ): PackingListModelAnswer["warnings"][number][] {
    return table.tooMany ? ["too_many_lines"] : [];
  }
}
