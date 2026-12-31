import { describe, expect, it } from "vitest";
import { Canvas } from "./canvas.js";
import { drawable, textWidth } from "./fonts.js";
import { writeTextPdf } from "./pdf.js";
import { copiedTexts } from "./testing/pdf-reader.js";

describe("a text that somebody typed or that a page said", () => {
  it.each([
    ["is left as it is", "PI-0061 №7, 5 €", "PI-0061 №7, 5 €"],
    ["has a sign for each character that the font lacks", "包装 7", "?? 7"],
    ["has one sign for a character of two units", "\u{1f4e6} box", "? box"],
    // An e and its accent, typed as two characters.
    ["is put together where it came in two parts", "Cafe\u0301", "Caf\u00e9"],
    ["has a blank for a control character", "a\u0000b\tc\nd", "a b c d"],
    // It turns the writing direction, and would hide the end of a name.
    ["has a blank for a character that nobody sees", "\u202egpj", " gpj"],
  ])("%s", (_name, typed, drawn) => {
    expect(drawable("sans", typed)).toBe(drawn);
  });

  it("can be drawn, copied and measured in each face after that", async () => {
    const said = drawable("sansBold", "Quill \u{1f4e6} 包 №7");
    const canvas = new Canvas();
    canvas.text(said, 40, 60, {
      font: "sansBold",
      size: 9,
      color: [0, 0, 0],
    });
    const pdf = await writeTextPdf(canvas.pages, {
      title: "A test",
      subject: "A test",
      keywords: [],
    });
    expect(await copiedTexts(pdf)).toContain("Quill ? ? №7");
    expect(textWidth("sansBold", said, 9)).toBeGreaterThan(20);
  });
});

describe("a document of many pages", () => {
  it("lets other work have a turn between two pages", async () => {
    const canvas = new Canvas();
    for (let page = 0; page < 5; page += 1) canvas.newPage();
    let turns = 0;
    let done = false;
    const other = () => {
      turns += 1;
      if (!done) setImmediate(other);
    };
    setImmediate(other);
    await writeTextPdf(canvas.pages, {
      title: "A test",
      subject: "A test",
      keywords: [],
    });
    done = true;
    expect(canvas.pages).toHaveLength(6);
    expect(turns).toBeGreaterThanOrEqual(5);
  });
});
