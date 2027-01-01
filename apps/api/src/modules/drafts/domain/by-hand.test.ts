import { describe, expect, it } from "vitest";
import {
  LIST_BY_HAND,
  WRITE_STATUS,
  addByHand,
  hasNoteToWriter,
} from "./by-hand.js";

describe("a note to the person who writes", () => {
  it.each([
    ["where the status goes", WRITE_STATUS],
    ["where the quantities go", LIST_BY_HAND],
    ["how many items the list still needs", addByHand(12)],
    ["one that an editor wrapped", LIST_BY_HAND.replace(" and ", " and\n  ")],
  ])("is found while it stands in the text: %s", (_, note) => {
    expect(hasNoteToWriter(`Hello,\n\n- ${note}\n\nKind regards`)).toBe(true);
  });

  it.each([
    ["is replaced", "Hello,\n\nWe can supply 12 of them.\n\nKind regards"],
    ["is another word in brackets", "Hello,\n\n(Our reference SO-1.)"],
    ["lost its brackets to a sentence", WRITE_STATUS.slice(1, -1)],
  ])("is gone once it %s", (_, text) => {
    expect(hasNoteToWriter(text)).toBe(false);
  });
});
