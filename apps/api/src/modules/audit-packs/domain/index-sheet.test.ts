import { PAGE, textWidth, type Canvas } from "@orderpilot/synthetic-documents";
import { describe, expect, it } from "vitest";
import { IndexSheet, linesOf, type Column } from "./index-sheet.js";

/** As wide as it is long. */
const wide = (text: string) => text.length;
const linesFor = (text: string, width: number) => linesOf(text, width, wide);

describe("the lines of a text", () => {
  it.each([
    ["stay one where it fits", "a b c", 5, ["a b c"]],
    ["break at a blank", "one two three", 7, ["one two", "three"]],
    [
      "break a word that is wider than its column",
      "abcdefgh ij",
      3,
      ["abc", "def", "gh", "ij"],
    ],
    [
      "join what is left of such a word to the next",
      "abcde f",
      4,
      ["abcd", "e f"],
    ],
    ["have no blank at either end", "  a   b  ", 9, ["a b"]],
    ["are none for no text", "  ", 9, []],
  ])("%s", (_name, text, width, lines) => {
    expect(linesFor(text, width)).toEqual(lines);
  });

  it("are never wider than the column", () => {
    const text = "Himvanta Electronics Pvt Ltd (C-0045) PO-NP-4219/REVISION-B";
    for (let width = 1; width < 70; width += 1) {
      for (const line of linesFor(text, width)) {
        expect(line.length, line).toBeLessThanOrEqual(width);
      }
    }
  });
});

const COLUMNS: readonly Column[] = [
  { label: "What", at: 0, width: 100 },
  { label: "Which", at: 120, width: 40 },
];
const textOn = (page: Canvas["pages"][number] | undefined) =>
  (page ?? []).flatMap((op) => (op.kind === "text" ? [op.text] : []));

describe("a sheet that is full", () => {
  it("says on the next page what goes on there, and names the columns again", () => {
    const sheet = new IndexSheet();
    sheet.begin("SO-0001", 50);
    sheet.head(COLUMNS);
    for (let row = 1; row <= 60; row += 1) {
      sheet.row(COLUMNS, [`row ${String(row)}`, "x"]);
    }
    const [first, second, ...more] = sheet.finish("The foot");
    expect(more).toEqual([]);
    expect(textOn(first).slice(0, 2)).toEqual(["What", "Which"]);
    expect(textOn(second).slice(0, 3)).toEqual([
      "SO-0001, continued",
      "What",
      "Which",
    ]);
    expect(
      [...textOn(first), ...textOn(second)].filter((text) =>
        text.startsWith("row"),
      ),
    ).toHaveLength(60);
    expect(textOn(first).slice(-2)).toEqual(["The foot", "Page 1 of 2"]);
    expect(textOn(second).slice(-2)).toEqual(["The foot", "Page 2 of 2"]);
  });

  it("keeps the lines of one row together", () => {
    const sheet = new IndexSheet();
    sheet.head(COLUMNS);
    for (let row = 1; row <= 40; row += 1) {
      sheet.row(COLUMNS, [["first line", "second line"], String(row)]);
    }
    const pages = sheet.finish("");
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      const words = textOn(page);
      expect(words.filter((t) => t === "first line").length).toBe(
        words.filter((t) => t === "second line").length,
      );
    }
  });

  it("draws nothing below its last line, and nothing beside the page", () => {
    const sheet = new IndexSheet();
    sheet.text("A sentence of some length. ".repeat(500), "body");
    sheet.pair("A heading ".repeat(30), "A state", "heading", "quiet");
    for (const page of sheet.finish("The foot")) {
      const texts = page.flatMap((op) => (op.kind === "text" ? [op] : []));
      const inside = texts.filter(({ text }) => !/^(The foot|Page)/.test(text));
      expect(Math.max(...inside.map(({ y }) => y))).toBeLessThan(
        PAGE.height - 50,
      );
      expect(Math.min(...texts.map(({ x }) => x))).toBeGreaterThanOrEqual(44);
    }
  });

  it("keeps a very long foot away from the number of the page", () => {
    const sheet = new IndexSheet();
    sheet.text("A line", "body");
    const [page = []] = sheet.finish(
      "Audit pack: A company with a very long name. ".repeat(10),
    );
    const [foot, number] = page
      .flatMap((op) => (op.kind === "text" ? [op] : []))
      .slice(-2);
    if (!foot || !number) throw new Error("The page has no foot");
    expect(foot.text).toMatch(/^Audit pack: A company/);
    expect(number.text).toBe("Page 1 of 1");
    expect(foot.x + textWidth(foot.font, foot.text, foot.size)).toBeLessThan(
      number.x,
    );
  });

  it("forgets what went on when the block is closed", () => {
    const sheet = new IndexSheet();
    sheet.begin("SO-0001", 50);
    sheet.close();
    sheet.text("A sentence of some length. ".repeat(500), "body");
    expect(sheet.finish("").flatMap(textOn).join()).not.toContain("continued");
  });
});
