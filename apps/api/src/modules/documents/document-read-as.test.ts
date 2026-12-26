import { describe, expect, it, vi } from "vitest";
import { readAsOf } from "./document.repository.js";

describe("the type an extraction was read as, read back (A-2, ADR 0096)", () => {
  const note = vi.fn<(message: string) => void>();

  it("reads a word of the four, and none when no extraction is stored", () => {
    expect(readAsOf({ extraction: { readAs: "PACKING_LIST" }, note })).toBe(
      "PACKING_LIST",
    );
    expect(readAsOf({ extraction: null, note })).toBeNull();
    expect(readAsOf(null)).toBeNull();
    expect(note).not.toHaveBeenCalled();
  });

  it("reads a word that does not parse as none, and says so in a fixed sentence", () => {
    expect(readAsOf({ extraction: { readAs: "AWB" }, note })).toBeNull();
    expect(note).toHaveBeenCalledTimes(1);
    expect(note.mock.calls[0]?.[0]).not.toContain("AWB");
  });
});
