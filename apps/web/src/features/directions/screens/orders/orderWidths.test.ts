import { describe, expect, it } from "vitest";
import { tableWidth, widthOf } from "./orderWidths";

// jsdom cannot lay out a real table (OrdersTable.tsx's own comment on WIDTH
// says where the pull request's real-browser measurement lives instead):
// what a unit test can hold is the arithmetic itself, so a changed width
// does not silently change the table's own minWidth, or a sideways scroll
// nobody asked for, without a test noticing.

describe("widthOf", () => {
  it("widens the order column for the facts folded under its number, at every fit", () => {
    for (const fit of ["dots", "full", "mid", "small", "tiny"] as const) {
      expect(widthOf("orderNo", fit, false)).toBe(132);
    }
  });

  it("trims the customer column a little more at mid, before touch is asked", () => {
    expect(widthOf("customerName", "mid", false)).toBe(176);
    expect(widthOf("customerName", "mid", true)).toBe(176);
  });

  it("widens the checkbox, the customer and the row menu on a touch screen", () => {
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
    expect(tableWidth(dots, "dots", false)).toBe(1038);
    expect(tableWidth(dots, "full", false)).toBe(1038);
  });

  it("adds up to less at mid, where the value and the PO number fold too", () => {
    expect(tableWidth(mid, "mid", false)).toBe(776);
  });

  it("adds up to less again at small and tiny, where the documents fold as well", () => {
    expect(tableWidth(small, "small", false)).toBe(652);
    expect(tableWidth(small, "tiny", false)).toBe(652);
  });

  it("adds up a little more on a touch screen, where the checkbox and the row menu are 44 px buttons", () => {
    expect(tableWidth(small, "small", true)).toBe(659);
  });
});
