import { describe, expect, it } from "vitest";
import { keptLineIndexes } from "./kept-lines.js";

const at = (...lines: (number | null)[]) =>
  lines.map((lineIndex) => ({ lineIndex }));

describe("the lines a person kept", () => {
  it("are the lines that were read, without the dropped ones, from the top down", () => {
    expect(
      keptLineIndexes({ lineCount: 4, fields: [], droppedLines: [2, 0] }),
    ).toEqual([1, 3]);
  });

  it("include a line only a field names, once", () => {
    expect(
      keptLineIndexes({
        lineCount: 1,
        fields: at(null, 5, 0, 5, 3),
        droppedLines: [3],
      }),
    ).toEqual([0, 5]);
  });

  it("are none when every line was dropped or none was read", () => {
    expect(
      keptLineIndexes({ lineCount: 2, fields: at(0, 1), droppedLines: [0, 1] }),
    ).toEqual([]);
    expect(
      keptLineIndexes({ lineCount: 0, fields: at(null), droppedLines: [] }),
    ).toEqual([]);
  });
});
