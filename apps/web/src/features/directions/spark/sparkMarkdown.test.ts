import { describe, expect, it } from "vitest";
import {
  countWords,
  parseInline,
  parseSparkText,
  plainTextOf,
  takeWords,
  type Block,
  type Inline,
} from "./sparkMarkdown";

const text = (value: string): Inline => ({ type: "text", text: value });

/** Every node of every block, so a test can say what kinds exist anywhere. */
function kinds(blocks: Block[]): Set<string> {
  const found = new Set<string>();
  const walk = (nodes: Inline[]) => {
    for (const node of nodes) {
      found.add(node.type);
      if (node.type === "strong" || node.type === "em") walk(node.children);
    }
  };
  for (const block of blocks) {
    found.add(block.type);
    if (block.type === "list") block.items.forEach(walk);
    else walk(block.children);
  }
  return found;
}

describe("the inline marks", () => {
  it.each([
    ["**bold**", [{ type: "strong", children: [text("bold")] }]],
    ["*it*", [{ type: "em", children: [text("it")] }]],
    ["_it_", [{ type: "em", children: [text("it")] }]],
    ["`x`", [{ type: "code", text: "x" }]],
    [
      "a **b *c*** d",
      [
        text("a "),
        {
          type: "strong",
          children: [text("b "), { type: "em", children: [text("c")] }],
        },
        text(" d"),
      ],
    ],
    ["a\nb", [text("a"), { type: "break" }, text("b")]],
  ])("reads %j", (source, expected) => {
    expect(parseInline(source)).toEqual(expected);
  });

  it.each([
    "**open",
    "open**",
    "* spaced *",
    "`open",
    "****",
    "[a link](https://example.test)",
    "snake_case_id",
    "SO_2026_1",
    "a ** b ** c",
  ])("leaves %j as literal text", (source) => {
    expect(parseInline(source)).toEqual([text(source)]);
  });

  it("reads _x_ as italic only at the edge of a word", () => {
    expect(parseInline("_x_")).toEqual([{ type: "em", children: [text("x")] }]);
    expect(parseInline("a _x_ b")).toEqual([
      text("a "),
      { type: "em", children: [text("x")] },
      text(" b"),
    ]);
  });

  it("does not read marks inside code", () => {
    expect(parseInline("`**x**`")).toEqual([{ type: "code", text: "**x**" }]);
  });
});

describe("the blocks", () => {
  it("reads paragraphs, a list that follows a line, and a numbered list", () => {
    const blocks = parseSparkText(
      "**What I can do:**\n- one\n- two\n\nThen:\n1. first\n2. second",
    );
    expect(blocks.map((block) => block.type)).toEqual([
      "paragraph",
      "list",
      "paragraph",
      "list",
    ]);
    expect(blocks[1]).toMatchObject({ ordered: false });
    expect(blocks[3]).toMatchObject({ ordered: true });
    expect(blocks[1]).toMatchObject({ items: [[text("one")], [text("two")]] });
  });

  it("reads `* ` as a bullet but `**x**` as bold", () => {
    expect(parseSparkText("* a")[0]).toMatchObject({ type: "list" });
    expect(parseSparkText("**a** b")[0]).toMatchObject({ type: "paragraph" });
  });

  it("draws a heading as its own block, and a heading inside an item as literal text", () => {
    expect(parseSparkText("## Stock")[0]).toMatchObject({ type: "heading" });
    expect(parseSparkText("- # not a heading")).toEqual([
      { type: "list", ordered: false, items: [[text("# not a heading")]] },
    ]);
    expect(parseSparkText("#nospace")[0]).toMatchObject({ type: "paragraph" });
  });

  it("carries on an item with the line that follows it", () => {
    expect(parseSparkText("- one\n  more")).toEqual([
      {
        type: "list",
        ordered: false,
        items: [[text("one"), { type: "break" }, text("more")]],
      },
    ]);
  });

  it("flattens an indented item into its list", () => {
    const [list] = parseSparkText("- a\n  - b");
    expect(list).toMatchObject({ type: "list" });
    expect(list?.type === "list" && list.items).toHaveLength(2);
  });

  it("gives nothing for empty text", () => {
    expect(parseSparkText("")).toEqual([]);
    expect(parseSparkText("  \n\n ")).toEqual([]);
  });
});

describe("everything outside the subset stays text, with no link or element", () => {
  it.each([
    "Line one <b>bold</b> [a link](https://example.test)\nLine two <img src=x>",
    "![alt](https://example.test/a.png)",
    "https://example.test/x and javascript:alert(1)",
    "<script>alert(1)</script>",
    "| a | b |\n|---|---|\n| 1 | 2 |",
    "```\ncode\n```",
    "> quoted",
  ])("keeps %j as text", (source) => {
    const found = kinds(parseSparkText(source));
    for (const kind of found) {
      expect(["paragraph", "text", "break", "list"]).toContain(kind);
    }
    expect(plainTextOf(parseSparkText(source)).replace(/\s+/gu, " ")).toContain(
      source.split("\n")[0]?.replace(/\s+/gu, " ").slice(0, 12),
    );
  });

  it("keeps the characters of markup as typed", () => {
    const [block] = parseSparkText("a <b>x</b> [l](u)");
    expect(block).toEqual({
      type: "paragraph",
      children: [text("a <b>x</b> [l](u)")],
    });
  });
});

describe("deep nesting and loose lists", () => {
  it("keeps nesting shallow however many marks open, so no walker can overflow the stack", () => {
    const deep = "*a ".repeat(5000) + "a* ".repeat(5000);
    const blocks = parseSparkText(deep);
    expect(() => plainTextOf(blocks)).not.toThrow();
    expect(() => countWords(blocks)).not.toThrow();
    expect(() => takeWords(blocks, 9000)).not.toThrow();
    expect(plainTextOf(blocks)).toContain("a");
    expect(countWords(blocks)).toBe(10_000);
  });

  it("reads a numbered list with blank lines between its items as one list", () => {
    const blocks = parseSparkText("1. a\n\n2. b\n\n3. c");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "list", ordered: true });
    expect((blocks[0] as { items: unknown[] }).items).toHaveLength(3);
  });

  it("ends the list when a paragraph follows the blank line, and a year is no list", () => {
    expect(parseSparkText("1. a\n\ntext").map((b) => b.type)).toEqual([
      "list",
      "paragraph",
    ]);
    expect(parseSparkText("2026. We sold 5")[0]?.type).toBe("paragraph");
  });
});

describe("a stress of marks", () => {
  it("reads 100k characters of markers in a bound that only guards against quadratic time", () => {
    const soup = "*`**[<_ ".repeat(12_500);
    const started = performance.now();
    const blocks = parseSparkText(soup);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(blocks.length).toBeGreaterThan(0);
    const unclosed = "**a ".repeat(25_000);
    const again = performance.now();
    expect(parseSparkText(unclosed).length).toBe(1);
    expect(performance.now() - again).toBeLessThan(1000);
  });
});

describe("words, writing in and the spoken text", () => {
  const blocks = parseSparkText("**Stock:** 12 on hand\n- one two\n- three");

  it("counts words in the texts, never the marks", () => {
    expect(countWords(blocks)).toBe(7);
  });

  it("shows the first words only, with no empty bullet before its words", () => {
    expect(plainTextOf(takeWords(blocks, 3))).toBe("Stock: 12 on");
    const two = takeWords(blocks, 5);
    expect(two.map((block) => block.type)).toEqual(["paragraph", "list"]);
    expect(plainTextOf(two)).toBe("Stock: 12 on hand one");
    // Four words end the first paragraph: the list has no word yet, so no bullet shows.
    expect(takeWords(blocks, 4).map((block) => block.type)).toEqual([
      "paragraph",
    ]);
    expect(takeWords(blocks, 0)).toEqual([]);
    expect(takeWords(blocks, 7)).toEqual(blocks);
  });

  it("says no marks, and joins the items of a list with a full stop", () => {
    expect(plainTextOf(parseSparkText("**A:**\n- one\n- two\n- three"))).toBe(
      "A: one. two. three",
    );
    expect(plainTextOf(parseSparkText("- one.\n- two"))).toBe("one. two");
    expect(plainTextOf(blocks)).not.toMatch(/[*]/u);
  });
});
