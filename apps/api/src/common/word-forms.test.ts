import { describe, expect, it } from "vitest";
import { singularOf } from "./word-forms.js";

describe("singularOf", () => {
  it.each([
    ["monitors", "monitor"],
    ["invoices", "invoice"],
    ["lists", "list"],
    ["hubs", "hub"],
    ["batteries", "battery"],
    ["switches", "switch"],
    ["brushes", "brush"],
    ["boxes", "box"],
    ["mice", "mouse"],
    ["pcs", "pc"],
  ])("%s is %s", (plural, singular) => {
    expect(singularOf(plural)).toBe(singular);
  });

  it.each(["invoice", "gps", "ups", "wireless", "4500123", "hx-mk-750b"])(
    "leaves %s alone",
    (word) => {
      expect(singularOf(word)).toBe(word);
    },
  );
});
