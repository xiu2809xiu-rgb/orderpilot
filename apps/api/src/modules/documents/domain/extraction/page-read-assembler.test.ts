import { describe, expect, it } from "vitest";
import {
  MAX_REPEATS,
  PageReadAssembler,
  type AssembledPage,
} from "./page-read-assembler.js";
import type { PageAnswer } from "./read-page-prompt.js";

const assembler = new PageReadAssembler();
const SENT = { width: 1000, height: 2000 };

type Line = PageAnswer["lines"][number];
const line = (
  text: string,
  box: number[],
  legibility: Line["legibility"] = "clear",
): Line => ({ text, box, legibility });

const doc = (lines: Line[]): PageAnswer => ({ kind: "document", lines });

function run(
  answer: PageAnswer,
  over: Partial<Parameters<PageReadAssembler["assemble"]>[0]> = {},
): AssembledPage {
  return assembler.assemble({
    answer,
    sent: SENT,
    pageNo: 1,
    firstSegmentNo: 1,
    ...over,
  });
}

function ok(result: AssembledPage) {
  if (!result.ok) throw new Error(`not ok: ${result.reason}`);
  return result;
}

describe("a page read by a model, assembled", () => {
  it("turns pixel boxes into fractions of our own sent size", () => {
    const { page } = ok(run(doc([line("PO-1001", [100, 200, 300, 260])])));
    expect(page.segments[0]?.box).toEqual([0.1, 0.1, 0.2, 0.03]);
    expect(page.segments[0]?.fontSize).toBeCloseTo(0.03, 5);
    expect(page.segments[0]?.flags).toEqual([
      { flag: "model_read", legibility: "clear" },
    ]);
  });

  it("maps the fractions into the picture's place on the page", () => {
    const { page } = ok(
      run(doc([line("PO-1001", [100, 200, 300, 260])]), {
        placement: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 },
      }),
    );
    expect(page.segments[0]?.box).toEqual([0.15, 0.25, 0.1, 0.015]);
  });

  it("clamps a box that is within two pixels of the edge, and drops one that is not", () => {
    const result = ok(
      run(
        doc([
          line("edge", [-2, -1, 50, 20]),
          ...[1, 2, 3, 4, 5, 6, 7].map((n) =>
            line(`keep ${String(n)}`, [100, 100 + n * 60, 300, 130 + n * 60]),
          ),
          line("past the left", [-3, 100, 60, 130]),
          line("past the right", [900, 100, 1003, 130]),
        ]),
      ),
    );
    expect(result.page.segments.map((s) => s.text)).toContain("edge");
    expect(result.page.segments).toHaveLength(8);
    expect(result.page.segments[0]?.box.slice(0, 2)).toEqual([0, 0]);
    expect(result.leftOut).toBe(2);
  });

  it("drops a line with a flat, upside-down, tiny or too narrow box", () => {
    const lines = [
      line("keep one", [100, 100, 300, 130]),
      line("keep two", [100, 200, 300, 230]),
      line("keep three", [100, 300, 300, 330]),
      line("keep four", [100, 400, 300, 430]),
      line("keep five", [100, 500, 300, 530]),
      line("keep six", [100, 600, 300, 630]),
      line("keep seven", [100, 700, 300, 730]),
      line("flat", [100, 800, 300, 800]),
      line("upside down", [300, 900, 100, 930]),
      line("tiny", [100, 1000, 103, 1002]),
    ];
    const result = ok(run(doc(lines)));
    expect(result.page.segments).toHaveLength(7);
    expect(result.leftOut).toBe(3);
    const narrow = run(
      doc([
        ...lines.slice(0, 9),
        line(
          "far too many characters for this little box",
          [100, 1100, 130, 1130],
        ),
      ]),
    );
    expect(ok(narrow).page.segments).toHaveLength(7);
  });

  it("does not trust an answer with more than 30 percent of its lines dropped", () => {
    const good = (n: number) =>
      line(`line ${String(n)}`, [100, n * 50, 300, n * 50 + 30]);
    const bad = (n: number) =>
      line(`bad ${String(n)}`, [100, n * 50, 90, n * 50 + 30]);
    const three = [1, 2, 3, 4, 5, 6, 7].map(good);
    expect(run(doc([...three, bad(8), bad(9), bad(10)])).ok).toBe(true);
    const result = run(doc([...three, bad(8), bad(9), bad(10), bad(11)]));
    expect(result).toEqual({ ok: false, reason: "too_many_dropped" });
  });

  it("keeps an identical line three times and no more, without counting repeats against the answer", () => {
    const lines = Array.from({ length: 5 }, (_, n) =>
      line("TOTAL", [100, 100 + n * 50, 300, 130 + n * 50]),
    );
    const result = ok(run(doc(lines)));
    expect(result.page.segments).toHaveLength(MAX_REPEATS);
    expect(result.leftOut).toBe(2);
  });

  it("refuses an answer over the line and character limits, and a document with no lines", () => {
    const many = Array.from({ length: 121 }, (_, n) =>
      line(`l${String(n)}`, [100, 10 + n * 15, 300, 20 + n * 15]),
    );
    expect(run(doc(many))).toEqual({ ok: false, reason: "too_many_lines" });
    expect(run(doc([line("x".repeat(301), [10, 10, 990, 40])]))).toEqual({
      ok: false,
      reason: "line_too_long",
    });
    expect(run(doc([line("y".repeat(300), [10, 10, 990, 40])])).ok).toBe(true);
    expect(run(doc([]))).toEqual({ ok: false, reason: "no_lines" });
  });

  it("accepts a blank page and a photo without text, with no segment", () => {
    for (const kind of ["blank", "photo_without_text"] as const) {
      const result = ok(run({ kind, lines: [] }));
      expect(result.page.segments).toEqual([]);
      expect(result.kind).toBe(kind);
    }
  });

  it("strips invisible, bidirectional, tag and control characters, and makes a line break a space", () => {
    const hostile =
      "PO\u200B-\u202E10\u2066\u20690\u{E0041}1\u0007\nSecond\r\nline\u2028end";
    const { page } = ok(run(doc([line(hostile, [100, 100, 900, 130])])));
    expect(page.segments[0]?.text).toBe("PO-1001 Second line end");
  });

  it("clusters rows by the vertical centre, and not by the order the model gave", () => {
    const result = ok(
      run(
        doc([
          line("qty", [600, 303, 700, 333]),
          line("Row two", [100, 400, 400, 430]),
          line("part", [100, 300, 300, 330]),
          line("price", [750, 298, 900, 328]),
          line("Title", [100, 100, 500, 140]),
        ]),
      ),
    );
    expect(result.page.segments.map((s) => [s.id, s.row, s.text])).toEqual([
      ["s1", 0, "Title"],
      ["s2", 1, "part"],
      ["s3", 1, "qty"],
      ["s4", 1, "price"],
      ["s5", 2, "Row two"],
    ]);
  });

  it("numbers segments on from the page before, and counts what it kept by legibility", () => {
    const result = ok(
      run(
        doc([
          line("one", [100, 100, 300, 130], "clear"),
          line("two", [100, 200, 300, 230], "faint"),
          line("three", [100, 300, 300, 330], "unsure"),
        ]),
        { firstSegmentNo: 8, pageNo: 2 },
      ),
    );
    expect(result.page.pageNo).toBe(2);
    expect(result.page.segments.map((s) => s.id)).toEqual(["s8", "s9", "s10"]);
    expect(result.nextSegmentNo).toBe(11);
    expect(result.counts).toEqual({ clear: 1, faint: 1, unsure: 1 });
    expect(result.page.characters).toBe(11);
  });
});
