import { describe, expect, it } from "vitest";
import { partsByDocument } from "./found-parts.js";

describe("partsByDocument", () => {
  it("keeps the parts of each document together, in the order they came in", () => {
    const parts = partsByDocument([
      { documentId: "a", partNo: "HX-MK-750B" },
      { documentId: "b", partNo: "HX-MS-310" },
      { documentId: "a", partNo: "HX-MK-750A" },
    ]);
    expect([...parts]).toEqual([
      ["a", ["HX-MK-750B", "HX-MK-750A"]],
      ["b", ["HX-MS-310"]],
    ]);
  });

  it("has nothing for a document that no part brought up", () => {
    expect(partsByDocument([]).get("a")).toBeUndefined();
  });
});
