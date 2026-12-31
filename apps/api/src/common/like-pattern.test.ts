import { describe, expect, it } from "vitest";
import { likeLiteral } from "./like-pattern.js";

describe("likeLiteral", () => {
  it("leaves a plain word as it was typed", () => {
    expect(likeLiteral("quillon 4500123")).toBe("quillon 4500123");
  });

  it("makes the two wildcards and the backslash stand for themselves, each time they are typed", () => {
    expect(likeLiteral("100%")).toBe("100\\%");
    expect(likeLiteral("a_b_c")).toBe("a\\_b\\_c");
    expect(likeLiteral("c:\\po")).toBe("c:\\\\po");
  });
});
