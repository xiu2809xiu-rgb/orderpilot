import { expect, it } from "vitest";
import { isPlaced } from "./isPlaced";

it.each([
  ["a sample order", null, true],
  ["a submitted order", "submitted", true],
  ["a draft", "draft", false],
  ["a void order", "void", false],
] as const)("says of %s whether it can have a pack", (_, captureState, is) => {
  expect(isPlaced({ captureState })).toBe(is);
});
