import { describe, expect, it } from "vitest";
import {
  AccuracyScorer,
  parseFieldId,
  sameValue,
  type GivenField,
  type TruthEntry,
} from "./accuracy-scorer.js";

// Synthetic values only. The truth is a PO with two lines.
const TRUTH: TruthEntry[] = [
  { id: "poNumber", value: "PO-1001" },
  { id: "currency", value: "USD" },
  { id: "lines.partNumber[0]", value: "AB-100" },
  { id: "lines.quantity[0]", value: "10" },
  { id: "lines.unitPrice[0]", value: "64.30" },
  { id: "lines.partNumber[1]", value: "CD-220" },
  { id: "lines.quantity[1]", value: "5" },
  { id: "lines.unitPrice[1]", value: "12.00" },
];

const right = (): GivenField[] =>
  TRUTH.map((t) => ({ id: t.id, value: t.value, confidence: 0.95 }));

const without = (id: string): GivenField[] =>
  right().filter((f) => f.id !== id);
const changed = (
  id: string,
  value: string | null,
  confidence = 0.6,
): GivenField[] =>
  right().map((f) => (f.id === id ? { id, value, confidence } : f));

const score = (given: GivenField[]) =>
  new AccuracyScorer().scoreDocument(TRUTH, given);

describe("the scorer on a right answer", () => {
  it("scores every field and every line right, and the document right", () => {
    const result = score(right());
    expect(result.fields.every((f) => f.verdict === "correct")).toBe(true);
    expect(result.lines).toEqual([
      { index: 0, correct: true },
      { index: 1, correct: true },
    ]);
    expect(result.documentCorrect).toBe(true);
    expect(result.invented).toEqual([]);
  });
});

describe("the scorer on a wrong answer", () => {
  it("scores one wrong quantity as one wrong field and one wrong line, and the other line stays right", () => {
    const result = score(changed("lines.quantity[1]", "6"));
    const verdicts = result.fields.filter((f) => f.verdict !== "correct");
    expect(verdicts.map((f) => [f.id, f.verdict])).toEqual([
      ["lines.quantity[1]", "wrong"],
    ]);
    expect(result.lines).toEqual([
      { index: 0, correct: true },
      { index: 1, correct: false },
    ]);
    expect(result.documentCorrect).toBe(false);
  });

  it("makes every line wrong when the header currency is wrong, and says it is the header's doing", () => {
    const result = score(changed("currency", "EUR"));
    expect(result.lines.map((l) => l.correct)).toEqual([false, false]);
  });

  it("counts a null value and an empty string as missed, never as right", () => {
    expect(score(changed("poNumber", null)).fields[0]?.verdict).toBe("missed");
    expect(score(changed("poNumber", "")).fields[0]?.verdict).toBe("missed");
    expect(score(without("poNumber")).fields[0]?.verdict).toBe("missed");
  });

  it("scores lines by position: the same lines in another order are all wrong", () => {
    const swapped = right().map((f) => {
      if (f.id.endsWith("[0]")) return { ...f, id: f.id.replace("[0]", "[1]") };
      if (f.id.endsWith("[1]")) return { ...f, id: f.id.replace("[1]", "[0]") };
      return f;
    });
    expect(score(swapped).lines.map((l) => l.correct)).toEqual([false, false]);
  });
});

describe("how values are compared", () => {
  it("takes 64.3 and 64.30 as the same price, and 64.31 as another", () => {
    expect(sameValue("money", "64.3", "64.30")).toBe(true);
    expect(sameValue("money", "64.31", "64.30")).toBe(false);
    expect(sameValue("quantity", "10.0", "10")).toBe(true);
    expect(sameValue("quantity", "10.0001", "10")).toBe(false);
  });

  it("takes a value that is not a number for a wrong price, and never throws", () => {
    expect(sameValue("money", "N/A", "64.30")).toBe(false);
    expect(sameValue("money", "1e3", "1000")).toBe(false);
    expect(sameValue("money", "1,000.00", "1000.00")).toBe(false);
    expect(score(changed("lines.unitPrice[0]", "N/A")).fields[4]?.verdict).toBe(
      "wrong",
    );
  });

  it("compares text, dates, currencies and addresses as exact strings", () => {
    expect(sameValue("text", "PO-1001", "PO-1001")).toBe(true);
    expect(sameValue("text", "po-1001", "PO-1001")).toBe(false);
    expect(sameValue("date", "2026-11-09", "2026-11-09")).toBe(true);
    expect(sameValue("currency", "usd", "USD")).toBe(false);
  });
});

describe("a wrong or invented value given with confidence", () => {
  it("counts a wrong value at 0.9 or more as wrongAtNinety, and at 0.89 as only wrong", () => {
    expect(
      score(changed("lines.unitPrice[0]", "65.00", 0.9)).fields[4]
        ?.wrongAtNinety,
    ).toBe(true);
    expect(
      score(changed("lines.unitPrice[0]", "65.00", 0.89)).fields[4]
        ?.wrongAtNinety,
    ).toBe(false);
  });

  it("does not count a missed field as wrongAtNinety, whatever its confidence", () => {
    expect(
      score(changed("poNumber", null, 0.99)).fields[0]?.wrongAtNinety,
    ).toBe(false);
  });

  it("lists a value on a field the truth lacks as invented, and at 0.9 or more as confident, apart from wrongAtNinety", () => {
    const given = [
      ...right(),
      { id: "freight", value: "140.00", confidence: 0.92 },
      { id: "tax", value: "9.00", confidence: 0.5 },
      { id: "subtotal", value: "", confidence: 0.99 },
    ];
    const result = score(given);
    expect(result.invented).toEqual([
      { id: "freight", confident: true },
      { id: "tax", confident: false },
    ]);
    expect(result.fields.some((f) => f.wrongAtNinety)).toBe(false);
    expect(result.documentCorrect).toBe(false);
  });

  it("leaves untruthed keys out of the denominator: the fields are the truth's fields", () => {
    expect(
      score([...right(), { id: "tax", value: "9.00", confidence: 0.5 }]).fields,
    ).toHaveLength(TRUTH.length);
  });
});

describe("the number of lines", () => {
  it("scores an extra line as invented and a missing line as missed, and the line counts differ", () => {
    const extra = score([
      ...right(),
      { id: "lines.partNumber[2]", value: "EF-300", confidence: 0.7 },
    ]);
    expect(extra.givenLineCount).toBe(3);
    expect(extra.truthLineCount).toBe(2);
    expect(extra.invented.map((i) => i.id)).toEqual(["lines.partNumber[2]"]);
    expect(extra.documentCorrect).toBe(false);

    const short = score(right().filter((f) => !f.id.endsWith("[1]")));
    expect(short.givenLineCount).toBe(1);
    expect(short.lines.map((l) => l.correct)).toEqual([true, false]);
  });
});

describe("a truth with a field that is no field of a PO", () => {
  it("throws, so a mistyped truth cannot score as if it were right", () => {
    expect(() =>
      new AccuracyScorer().scoreDocument([{ id: "poNumbre", value: "x" }], []),
    ).toThrow(/does not know/);
    expect(parseFieldId("lines.quantity[12]")).toEqual({
      key: "lines.quantity",
      lineIndex: 12,
    });
    expect(parseFieldId("lines.nope[0]")).toBeNull();
  });
});
