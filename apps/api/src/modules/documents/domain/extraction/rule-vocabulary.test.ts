import { describe, expect, it } from "vitest";
import {
  promptPagesOf,
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import { ValueFinder } from "./po-rule-finder.js";
import { LabelMatcher, RuleBoard } from "./po-rule-pieces.js";
import { PoRuleTable } from "./po-rule-table.js";
import {
  BARE_DATE_LABELS,
  BARE_NUMBER_LABELS,
  CAPTIONS,
  HEADING_WORDS,
  LABEL_ROWS,
  TABLE_OWN_KINDS,
} from "./po-rule-words.js";
import { PO_VOCABULARY, type RuleVocabulary } from "./rule-vocabulary.js";

// A vocabulary is what a reader is given instead of reaching for the PO's
// tables (A-2, ADR 0096). The PO's is today's tables, handed over as they are.

const HEADING: RuleRowSpec = [
  [6, "Part number"],
  [30, "Description"],
  [62, "Qty"],
  [72, "Unit price"],
  [86, "Amount"],
];
const LINE: RuleRowSpec = [
  [6, "ZZ-1"],
  [30, "Synthetic widget"],
  [62, "10"],
  [72, "5.00"],
  [86, "50.00"],
];

const boardOf = (...rows: RuleRowSpec[]) =>
  new RuleBoard(promptPagesOf(rulePages(rows)));

describe("the PO's vocabulary", () => {
  it("is today's tables, the very same arrays", () => {
    expect(PO_VOCABULARY.labelRows).toBe(LABEL_ROWS);
    expect(PO_VOCABULARY.captions).toBe(CAPTIONS);
    expect(PO_VOCABULARY.bareNumber.labels).toBe(BARE_NUMBER_LABELS);
    expect(PO_VOCABULARY.bareDate.labels).toBe(BARE_DATE_LABELS);
    expect(PO_VOCABULARY.headingWords).toBe(HEADING_WORDS);
    expect(PO_VOCABULARY.tableOwnKinds).toBe(TABLE_OWN_KINDS);
    expect(PO_VOCABULARY.bareNumber.target).toBe("poNumber");
    expect(PO_VOCABULARY.bareDate.target).toBe("poDate");
    expect(PO_VOCABULARY.tableEndTargets).toEqual([
      "subtotal",
      "tax",
      "freight",
      "total",
    ]);
    expect(PO_VOCABULARY.lineCells).toEqual([
      "part",
      "description",
      "quantity",
      "unitPrice",
      "amount",
    ]);
  });
});

describe("a reader given another vocabulary", () => {
  const piWords: RuleVocabulary = {
    ...PO_VOCABULARY,
    bareNumber: { labels: BARE_NUMBER_LABELS, target: "piNumber" },
    bareDate: { labels: BARE_DATE_LABELS, target: "piDate" },
  };

  it("points a bare number at the vocabulary's own number, and a bare date at its own date", () => {
    const board = boardOf([[6, "No. 4800"]], [[6, "Date 12 Dec 2026"]]);
    const asPo = new LabelMatcher(board);
    const asPi = new LabelMatcher(board, piWords);
    const [number, date] = board.pieces;
    if (number === undefined || date === undefined) throw new Error("pieces");
    expect(asPo.of(number)?.target).toBe("poNumber");
    expect(asPo.of(date)?.target).toBe("poDate");
    expect(asPi.of(number)?.target).toBe("piNumber");
    expect(asPi.of(date)?.target).toBe("piDate");
  });

  it("holds a bare number to the vocabulary's own number, above the item table only", () => {
    const board = boardOf(HEADING, LINE, [[6, "No. 4800"]]);
    const labels = new LabelMatcher(board, piWords);
    const table = new PoRuleTable(board, labels, piWords).find();
    const [range] = table.ranges;
    const finder = new ValueFinder(
      board,
      labels,
      () => false,
      range === undefined ? null : { page: range.page, row: range.from },
      piWords,
    );
    // The bare number stands under the table: it is not the PI's number.
    expect(finder.hitsOf("piNumber")).toEqual([]);
    const above = boardOf([[6, "No. 4800"]], HEADING, LINE);
    const aboveLabels = new LabelMatcher(above, piWords);
    const aboveTable = new PoRuleTable(above, aboveLabels, piWords).find();
    const top = aboveTable.ranges[0];
    const aboveFinder = new ValueFinder(
      above,
      aboveLabels,
      () => false,
      top === undefined ? null : { page: top.page, row: top.from },
      piWords,
    );
    expect(aboveFinder.scalar("piNumber", "text").map((c) => c.text)).toEqual([
      "4800",
    ]);
  });

  it("reads a number-shaped value for the new numbers as it does for the PO's", () => {
    const board = boardOf([
      [6, "PI number"],
      [30, "PI-DEMO-0001"],
    ]);
    const labels = new LabelMatcher(board, {
      ...PO_VOCABULARY,
      labelRows: [
        ...LABEL_ROWS,
        { target: "piNumber", labels: ["pi number"], loose: [] },
      ],
    });
    const finder = new ValueFinder(board, labels, () => false, null);
    expect(finder.scalar("piNumber", "text").map((c) => c.text)).toEqual([
      "PI-DEMO-0001",
    ]);
  });

  it("reads only the cells the vocabulary names: a column beside Qty is never taken for a price", () => {
    const board = boardOf(HEADING, LINE);
    const labels = new LabelMatcher(board);
    const quantityOnly: RuleVocabulary = {
      ...PO_VOCABULARY,
      lineCells: ["part", "description", "quantity"],
    };
    const [line] = new PoRuleTable(board, labels, quantityOnly).find().lines;
    expect(line?.quantity?.text).toBe("10");
    expect(line?.unitPrice).toBeNull();
    expect(line?.amount).toBeNull();
    const [whole] = new PoRuleTable(board, labels).find().lines;
    expect(whole?.unitPrice?.text).toBe("5.00");
  });

  it("ends the table at the labels the vocabulary names, and at no other", () => {
    const board = boardOf(HEADING, LINE, [
      [6, "Total qty"],
      [62, "12"],
    ]);
    const labelRows = [
      ...LABEL_ROWS,
      { target: "totalQuantity" as const, labels: ["total qty"], loose: [] },
    ];
    const without: RuleVocabulary = { ...PO_VOCABULARY, labelRows };
    const withEnd: RuleVocabulary = {
      ...without,
      tableEndTargets: [...PO_VOCABULARY.tableEndTargets, "totalQuantity"],
    };
    const linesWith = (vocabulary: RuleVocabulary) =>
      new PoRuleTable(
        board,
        new LabelMatcher(board, vocabulary),
        vocabulary,
      ).find().lines.length;
    // With no end label of its own the total row reads as a second line: that is what the label is for.
    expect(linesWith(without)).toBe(2);
    expect(linesWith(withEnd)).toBe(1);
  });
});
