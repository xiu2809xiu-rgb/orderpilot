import { describe, expect, it } from "vitest";
import {
  promptPagesOf,
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import { LabelMatcher, RuleBoard } from "./po-rule-pieces.js";
import { PoRuleTable, type TableResult } from "./po-rule-table.js";

const tableOf = (...pages: (readonly RuleRowSpec[])[]): TableResult => {
  const board = new RuleBoard(promptPagesOf(rulePages(...pages)));
  return new PoRuleTable(board, new LabelMatcher(board)).find();
};

const texts = (result: TableResult) =>
  result.lines.map((line) => [
    line.part?.text ?? null,
    line.description?.text ?? null,
    line.quantity?.text ?? null,
    line.unitPrice?.text ?? null,
    line.amount?.text ?? null,
  ]);

const HEADING: RuleRowSpec = [
  [6, "Part number"],
  [30, "Description"],
  [62, "Qty"],
  [72, "Unit price"],
  [86, "Amount"],
];

describe("a description that runs into the unit column", () => {
  const unitHeading: RuleRowSpec = [
    [5, "LN"],
    [9, "PART NO."],
    [24, "DESCRIPTION"],
    [49, "UOM"],
    [57, "QTY"],
    [62, "UNIT PRICE"],
    [78, "LINE AMOUNT"],
  ];

  it("drops a unit word that the text layer joined to the description, only when nothing stands in the unit column", () => {
    const result = tableOf([
      unitHeading,
      [
        [5, "1"],
        [9, "DS-1"],
        [24, "Access Control Terminal PCS"],
        [59, "4"],
        [64, "117.80"],
        [80, "471.20"],
      ],
      [
        [5, "2"],
        [9, "PZ-2"],
        [24, "Tower Server"],
        [49, "PCS"],
        [59, "3"],
        [64, "2.00"],
        [80, "6.00"],
      ],
    ]);
    expect(texts(result).map((line) => line[1])).toEqual([
      "Access Control Terminal",
      "Tower Server",
    ]);
  });

  it("keeps a last word that is not a unit, and keeps every word when the table has no unit column", () => {
    const withUnit = tableOf([
      unitHeading,
      [
        [5, "1"],
        [9, "DS-1"],
        [24, "Access Control Terminal Lite"],
        [59, "4"],
        [64, "117.80"],
        [80, "471.20"],
      ],
    ]);
    expect(texts(withUnit)[0]?.[1]).toBe("Access Control Terminal Lite");
    const without = tableOf([
      HEADING,
      [
        [6, "AB-1"],
        [30, "Access Control Terminal PCS"],
        [62, "4"],
        [72, "2.00"],
        [86, "8.00"],
      ],
    ]);
    expect(texts(without)[0]?.[1]).toBe("Access Control Terminal PCS");
  });
});

describe("the item table of the rule reader", () => {
  it("finds the heading row by three words of the table's own, and no row before it is a line", () => {
    const result = tableOf([
      [
        [6, "Quantity: 5"],
        [30, "Part number: X-1"],
      ],
      HEADING,
      [
        [6, "AB-1"],
        [30, "A thing"],
        [62, "5"],
        [72, "2.00"],
        [86, "10.00"],
      ],
    ]);
    expect(texts(result)).toEqual([["AB-1", "A thing", "5", "2.00", "10.00"]]);
    expect(result.ranges).toEqual([{ page: 1, from: 1, to: 2 }]);
  });

  it("finds no table when no row has three of its words", () => {
    const result = tableOf([
      [
        [6, "Part number"],
        [30, "Description"],
      ],
      [
        [6, "AB-1"],
        [30, "A thing"],
      ],
    ]);
    expect(result.lines).toEqual([]);
    expect(result.ranges).toEqual([]);
  });

  it("reads a heading piece that holds two or three headings as that many columns", () => {
    const result = tableOf([
      [
        [6, "No. PART NUMBER"],
        [30, "Description"],
        [62, "Qty"],
        [72, "Price"],
      ],
      [
        [6, "1"],
        [10, "ZK-9"],
        [30, "Ninth thing"],
        [62, "3"],
        [72, "4.00"],
      ],
    ]);
    expect(texts(result)).toEqual([["ZK-9", "Ninth thing", "3", "4.00", null]]);
  });

  it("reads and drops a column it does not know, wherever it stands", () => {
    const result = tableOf([
      [
        [6, "Qty"],
        [14, "Colour"],
        [34, "Part no."],
        [52, "Description"],
        [76, "Unit price"],
      ],
      [
        [6, "7"],
        [14, "Red"],
        [34, "RR-5"],
        [52, "Cable"],
        [78, "1.25"],
      ],
    ]);
    expect(texts(result)).toEqual([["RR-5", "Cable", "7", "1.25", null]]);
  });

  it("puts a row with fewer pieces into the nearest columns, in order, one piece to a column", () => {
    const result = tableOf([
      HEADING,
      [
        [6, "AB-1"],
        [30, "A thing"],
        [62, "5"],
        [72, "2.00"],
        [86, "10.00"],
      ],
      // No part number: the first piece is nearer the description than the part number.
      [
        [31, "Unnumbered thing"],
        [63, "2"],
        [73, "3.00"],
        [87, "6.00"],
      ],
    ]);
    expect(texts(result)[1]).toEqual([
      null,
      "Unnumbered thing",
      "2",
      "3.00",
      "6.00",
    ]);
    expect(result.lines[1]?.quantity?.certainty).toBe("probable");
    expect(result.lines[0]?.quantity?.certainty).toBe("clear");
  });

  it("continues a description on the row directly under, and only directly under", () => {
    const result = tableOf([
      HEADING,
      [
        [6, "AB-1"],
        [30, "A long"],
        [62, "5"],
        [72, "2.00"],
        [86, "10.00"],
      ],
      [[30, "description"]],
      [[30, "and more"]],
      [
        [6, "AB-2"],
        [30, "Another"],
        [62, "1"],
        [72, "1.00"],
        [86, "1.00"],
      ],
      [],
      [[30, "stray row after a gap"]],
    ]);
    expect(result.lines.map((line) => line.description?.text)).toEqual([
      "A long\ndescription\nand more",
      "Another",
    ]);
    expect(result.lines[0]?.description?.ids).toHaveLength(3);
  });

  it("ends at the first row with a total's label, and a column called Total is not one", () => {
    const result = tableOf([
      [
        [6, "Part number"],
        [30, "Description"],
        [62, "Qty"],
        [72, "Unit price"],
        [86, "Total"],
      ],
      [
        [6, "AB-1"],
        [30, "A thing"],
        [62, "5"],
        [72, "2.00"],
        [86, "10.00"],
      ],
      [
        [70, "Subtotal"],
        [86, "10.00"],
      ],
      [
        [6, "AB-9"],
        [30, "Not a line"],
        [62, "1"],
        [72, "1.00"],
        [86, "1.00"],
      ],
    ]);
    expect(texts(result)).toEqual([["AB-1", "A thing", "5", "2.00", "10.00"]]);
  });

  it("ends at a row with no quantity", () => {
    const result = tableOf([
      HEADING,
      [
        [6, "AB-1"],
        [30, "A thing"],
        [62, "5"],
        [72, "2.00"],
        [86, "10.00"],
      ],
      [
        [6, "Remarks"],
        [30, "Goods to be packed in wooden crates"],
      ],
      [
        [6, "AB-2"],
        [30, "Another"],
        [62, "1"],
        [72, "1.00"],
        [86, "1.00"],
      ],
    ]);
    expect(result.lines).toHaveLength(1);
  });

  it("goes on with a heading row on the next page, and stops at a page that has none", () => {
    const line = (part: string): RuleRowSpec => [
      [6, part],
      [30, "A thing"],
      [62, "1"],
      [72, "1.00"],
      [86, "1.00"],
    ];
    const result = tableOf(
      [HEADING, line("P-1")],
      [HEADING, line("P-2")],
      [line("P-3")],
    );
    expect(result.lines.map((l) => l.part?.text)).toEqual(["P-1", "P-2"]);
    expect(result.ranges.map((r) => r.page)).toEqual([1, 2]);
  });

  it("does not go on to the next page when a total ended the table", () => {
    const result = tableOf(
      [
        HEADING,
        [
          [6, "P-1"],
          [30, "A thing"],
          [62, "1"],
          [72, "1.00"],
          [86, "1.00"],
        ],
        [
          [70, "Total"],
          [86, "1.00"],
        ],
      ],
      [
        HEADING,
        [
          [6, "P-2"],
          [30, "A thing"],
          [62, "1"],
          [72, "1.00"],
          [86, "1.00"],
        ],
      ],
    );
    expect(result.lines.map((l) => l.part?.text)).toEqual(["P-1"]);
  });

  it("skips a piece that is hidden, so it is never a column or a cell", () => {
    const result = tableOf([
      [...HEADING, [95, "Secret", "hidden"]],
      [
        [6, "AB-1"],
        [30, "A thing"],
        [45, "Hidden note", "hidden"],
        [62, "5"],
        [72, "2.00"],
        [86, "10.00"],
      ],
    ]);
    expect(texts(result)).toEqual([["AB-1", "A thing", "5", "2.00", "10.00"]]);
  });

  it("notes a currency code in a heading, with the piece it is in", () => {
    const result = tableOf([
      [
        [6, "Part number"],
        [30, "Description"],
        [62, "Qty"],
        [72, "Unit price (USD)"],
        [86, "Amount"],
      ],
    ]);
    expect(result.codes).toHaveLength(1);
    expect(result.codes[0]?.code).toBe("USD");
  });

  it("says there are too many lines past 40 and gives none", () => {
    const rows = Array.from({ length: 45 }, (_, n): RuleRowSpec => [
      [6, `P-${String(n)}`],
      [30, "A thing"],
      [62, "1"],
      [72, "1.00"],
      [86, "1.00"],
    ]);
    const result = tableOf([HEADING, ...rows]);
    expect(result.tooMany).toBe(true);
    expect(result.lines).toEqual([]);
  });
});

describe("a column headed Item beside a column of line numbers (#652)", () => {
  const heading: RuleRowSpec = [
    [10, "No."],
    [16, "Part number"],
    [30, "Item"],
    [61, "Qty"],
    [68, "Unit price"],
    [82, "Amount"],
  ];
  const row: RuleRowSpec = [
    [10, "1"],
    [16, "DS-1"],
    [30, "Access control terminal"],
    [61, "4"],
    [71, "10.00"],
    [85, "40.00"],
  ];

  it("stays the line number in a PO's table: the PO's readings are as they were", () => {
    expect(texts(tableOf([heading, row]))).toEqual([
      ["DS-1", null, "4", "10.00", "40.00"],
    ]);
  });
});
