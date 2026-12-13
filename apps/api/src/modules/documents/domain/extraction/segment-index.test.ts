import { describe, expect, it } from "vitest";
import type { Segment } from "../text-layer.js";
import { SegmentIndex } from "./segment-index.js";

const seg = (
  id: string,
  text: string,
  flags: Segment["flags"] = [],
): Segment => ({
  id,
  row: 0,
  text,
  box: [0.1, 0.1, 0.2, 0.02],
  fontSize: 10,
  flags,
});

describe("the segment index", () => {
  it("lists segments in id order across pages, with each page and place", () => {
    const index = new SegmentIndex([
      { pageNo: 2, segments: [seg("s10", "ten"), seg("s2", "two")] },
      { pageNo: 1, segments: [seg("s1", "one")] },
    ]);
    expect(index.all().map((e) => [e.segment.id, e.pageNo, e.order])).toEqual([
      ["s1", 1, 0],
      ["s2", 2, 1],
      ["s10", 2, 2],
    ]);
    expect(index.get("s2")?.match.text).toBe("two");
    expect(index.get("s3")).toBeUndefined();
  });

  it("names each hidden reason once in the shared order, and marks a rotated segment", () => {
    const index = new SegmentIndex([
      {
        pageNo: 1,
        segments: [
          seg("s1", "x", [
            { flag: "hidden", reason: "tiny_text" },
            { flag: "hidden", reason: "white_text" },
            { flag: "hidden", reason: "tiny_text" },
            { flag: "rotated" },
          ]),
        ],
      },
    ]);
    expect(index.get("s1")?.hidden).toEqual(["white_text", "tiny_text"]);
    expect(index.get("s1")?.rotated).toBe(true);
  });

  it("refuses a repeated id and an id that is not an s with a number", () => {
    expect(
      () =>
        new SegmentIndex([
          { pageNo: 1, segments: [seg("s1", "a"), seg("s1", "b")] },
        ]),
    ).toThrow(RangeError);
    expect(
      () => new SegmentIndex([{ pageNo: 1, segments: [seg("x1", "a")] }]),
    ).toThrow(RangeError);
  });
});
