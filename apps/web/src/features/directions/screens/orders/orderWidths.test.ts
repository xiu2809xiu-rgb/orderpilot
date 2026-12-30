import { describe, expect, it } from "vitest";
import { tableWidth, widthOf } from "./orderWidths";

// jsdom cannot lay out a real table (scroll-edges.spec.ts measures one in a
// browser): what a unit test can hold is the arithmetic itself, so a changed
// width does not silently change the table's own minWidth, or a sideways
// scroll nobody asked for, without a test noticing.

describe("widthOf", () => {
  it("widens the order column for the facts folded under its number, at every fit", () => {
    for (const fit of ["dots", "full", "mid", "small", "tiny"] as const) {
      expect(widthOf("orderNo", fit, false)).toBe(132);
    }
  });

  it("trims the customer column a little more at mid, before touch is asked", () => {
    expect(widthOf("customerName", "mid", false)).toBe(166);
    expect(widthOf("customerName", "mid", true)).toBe(166);
  });

  it("widens the checkbox and the row menu on a touch screen, and leaves the customer as it is", () => {
    expect(widthOf("select", "small", true)).toBe(44);
    expect(widthOf("customerName", "small", true)).toBe(188);
    expect(widthOf("actions", "small", true)).toBe(45);
  });

  it("falls back to its own width otherwise, and 120 px for a column never measured", () => {
    expect(widthOf("step", "small", false)).toBe(250);
    expect(widthOf("nonsense", "small", false)).toBe(120);
  });
});

describe("tableWidth", () => {
  // The default columns at each fit, held at and the ship date already
  // folded under the number, since orderFit.ts folds both at every one.
  const dots = [
    "orderNo",
    "externalDocumentNo",
    "customerName",
    "step",
    "amount",
    "docs",
  ];
  const mid = ["orderNo", "customerName", "step", "docs"];
  const small = ["orderNo", "customerName", "step"];

  it("adds up the same total at dots and full: both fold the same two columns", () => {
    expect(tableWidth(dots, "dots", false)).toBe(1030);
    expect(tableWidth(dots, "full", false)).toBe(1030);
  });

  it("adds up to less at mid, where the value and the PO number fold too", () => {
    expect(tableWidth(mid, "mid", false)).toBe(766);
  });

  it("adds up to less again at small and tiny, where the documents fold as well", () => {
    expect(tableWidth(small, "small", false)).toBe(644);
    expect(tableWidth(small, "tiny", false)).toBe(644);
  });

  it("adds up a little more on a touch screen, where the checkbox and the row menu are 44 px buttons", () => {
    expect(tableWidth(small, "small", true)).toBe(659);
  });

  // The panel (16 rem, 18 from 1400 px, 4 as the rail), the shell's own 12 px,
  // the page's 24 px on each side and the table's two borders (shell.css).
  const beside = (window: number, panel: number) => window - panel - 62;
  // What a mouse's scroll bar takes, and a finger's does not.
  const BAR = 15;

  it.each([
    [1440, 288, dots, "dots"],
    [1400, 288, dots, "full"],
    [1366, 256, dots, "full"],
    [1100, 256, mid, "mid"],
    [820, 64, small, "small"],
  ] as const)(
    "fits a window of %i px beside the panel, with the page's scroll bar or for a finger",
    (window, panel, columns, fit) => {
      const room = beside(window, panel);
      expect(tableWidth(columns, fit, false)).toBeLessThanOrEqual(room - BAR);
      expect(tableWidth(columns, fit, true)).toBeLessThanOrEqual(room);
    },
  );
});
