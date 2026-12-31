import { describe, expect, it } from "vitest";
import { activeCell, nearestCell, sanitizeDigits, typedOver } from "./digits";

describe("sanitizeDigits", () => {
  it("keeps digits and the first six", () => {
    expect(sanitizeDigits("12 34-56789")).toBe("123456");
    expect(sanitizeDigits("abc")).toBe("");
    expect(sanitizeDigits("")).toBe("");
  });

  it("reads full-width and other-script numerals as no digit at all", () => {
    expect(sanitizeDigits("１２３")).toBe("");
  });
});

describe("activeCell", () => {
  it("counts the digits before the caret", () => {
    expect(activeCell("123", 3)).toBe(3);
    expect(activeCell("123", 1)).toBe(1);
    expect(activeCell("1 2 3", 3)).toBe(2);
  });

  it("rests on the sixth cell when the caret is past it", () => {
    expect(activeCell("123456", 6)).toBe(5);
  });

  it("reads the whole text when there is no caret", () => {
    expect(activeCell("12", null)).toBe(2);
  });
});

describe("nearestCell", () => {
  // Six cells of 30 px with 10 px between them, from 100 px on.
  const middles = [115, 155, 195, 235, 275, 315];

  it("finds the cell a person presses, on its middle and at its edges", () => {
    expect(nearestCell(115, middles, 6)).toBe(0);
    expect(nearestCell(141, middles, 6)).toBe(1);
    expect(nearestCell(169, middles, 6)).toBe(1);
    expect(nearestCell(315, middles, 6)).toBe(5);
  });

  it("takes the nearer cell for a press between two, and the later one half way", () => {
    expect(nearestCell(134, middles, 6)).toBe(0);
    expect(nearestCell(136, middles, 6)).toBe(1);
    expect(nearestCell(135, middles, 6)).toBe(1);
  });

  it("takes the first or the last cell for a press outside them", () => {
    expect(nearestCell(0, middles, 6)).toBe(0);
    expect(nearestCell(900, middles, 6)).toBe(5);
  });

  it("never goes past the first empty cell", () => {
    expect(nearestCell(315, middles, 2)).toBe(2);
    expect(nearestCell(315, middles, 0)).toBe(0);
    expect(nearestCell(115, middles, 2)).toBe(0);
  });

  it("takes the first empty cell where nothing is laid out", () => {
    expect(nearestCell(50, [0, 0, 0, 0, 0, 0], 3)).toBe(3);
    expect(nearestCell(50, [0, 0, 0, 0, 0, 0], 6)).toBe(5);
  });
});

describe("typedOver", () => {
  it("replaces the digit under the caret when one digit was inserted into a full code", () => {
    expect(typedOver("123456", "1293456", 3)).toBe("129456");
    expect(typedOver("123456", "9123456", 1)).toBe("923456");
  });

  it("leaves a keystroke after the sixth digit, a letter and a short code as they came", () => {
    expect(typedOver("123456", "1234569", 7)).toBe("1234569");
    expect(typedOver("123456", "12x3456", 3)).toBe("12x3456");
    expect(typedOver("12345", "123945", 4)).toBe("123945");
  });

  it("leaves an autofill or a paste of several characters as it came", () => {
    expect(typedOver("123456", "123 4567", 4)).toBe("123 4567");
    expect(typedOver("123456", "1234567", null)).toBe("1234567");
  });
});
