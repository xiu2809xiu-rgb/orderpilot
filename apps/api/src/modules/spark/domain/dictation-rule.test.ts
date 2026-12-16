import { describe, expect, it } from "vitest";
import { dictationRuleOf } from "./dictation-rule.js";

describe("the dictation rule", () => {
  it("offers the browser's speech service only for the word synthetic", () => {
    expect(dictationRuleOf(() => "synthetic")).toEqual({
      browserService: true,
    });
  });

  it("refuses it for real data, an unknown word, nothing and a setting that throws", () => {
    for (const read of [
      () => "real",
      () => "Synthetic",
      () => "",
      () => undefined,
      () => {
        throw new Error("unreadable");
      },
    ]) {
      expect(dictationRuleOf(read)).toEqual({ browserService: false });
    }
  });
});
