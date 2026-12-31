import type { SparkSource } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { linkIds, linkTableOf } from "./sparkInlineLinks";
import { foundPaper } from "./sparkTestKit";

const order = (id: string): SparkSource => ({
  kind: "order",
  id,
  label: `Order ${id}`,
});
const item = (id: string): SparkSource => ({
  kind: "item",
  id,
  label: `Item ${id}`,
});

const table = linkTableOf([order("SO-20261210-0001"), item("I-0025")]);

/** Only the ids that were made links, in order. */
const linked = (text: string, from = table): string[] =>
  linkIds(text, from).flatMap((piece) =>
    typeof piece === "string" ? [] : [piece.id],
  );

describe("which record numbers in a text become links", () => {
  it("links an id the sources vouch for, to the route the app makes", () => {
    expect(linkIds("Stock of I-0025 is 12", table)).toEqual([
      "Stock of ",
      { id: "I-0025", to: "/master-data/items/I-0025" },
      " is 12",
    ]);
    expect(linkIds("SO-20261210-0001", table)).toEqual([
      { id: "SO-20261210-0001", to: "/orders/SO-20261210-0001" },
    ]);
  });

  it("never links an id that no source vouches for, even one shaped like the others", () => {
    expect(linked("Item I-0026 and order SO-20261210-0002")).toEqual([]);
    expect(linked("I-0025", linkTableOf([]))).toEqual([]);
  });

  it.each([
    ["I-0025.", ["I-0025"]],
    ["(I-0025)", ["I-0025"]],
    ["I-0025, then", ["I-0025"]],
    ['"I-0025"', ["I-0025"]],
    ["see I-0025: yes", ["I-0025"]],
    ["I-0025?", ["I-0025"]],
  ])("links with punctuation beside it: %j", (text, expected) => {
    expect(linked(text)).toEqual(expected);
  });

  it.each([
    "I-00251",
    "XI-0025",
    "I-0025/2",
    "I-0025.5",
    "I-0025-A",
    "I-0025's",
    "a_I-0025",
    "i-0025",
  ])("does not link an id inside something longer: %j", (text) => {
    expect(linked(text)).toEqual([]);
  });

  it("links the same id each time it appears", () => {
    expect(linked("I-0025 and again I-0025.")).toEqual(["I-0025", "I-0025"]);
  });

  it("leaves an id alone when two kinds of source share it", () => {
    const both = linkTableOf([order("X-1"), item("X-1"), item("I-0025")]);
    expect(linked("X-1 and I-0025", both)).toEqual(["I-0025"]);
  });

  it("leaves a plain word alone that is also the name of a page of the guide", () => {
    const guide = linkTableOf([
      { kind: "help", id: "theme", label: "Change between light and dark" },
      item("I-0025"),
    ]);
    expect(linked("Press the theme switch, then I-0025", guide)).toEqual([
      "I-0025",
    ]);
  });

  it("does not link a kind with no page, or an id with odd characters", () => {
    const odd = linkTableOf([
      { kind: "exception", id: "EX-1", label: "Exception" },
      { kind: "kpi", id: "KPI-1", label: "KPI" },
      item("I 0025"),
      item("I/0025"),
    ]);
    expect(odd.size).toBe(0);
    expect(linked("EX-1 KPI-1 I 0025 I/0025", odd)).toEqual([]);
  });

  // The model's words may name any number. The way to a paper is its row.
  it("does not link the number of a paper that a search found", () => {
    const found = linkTableOf([foundPaper("PK-5512")]);
    expect(linked("PK-5512 is here", found)).toEqual([]);
  });

  it("returns the text whole when there is nothing to link", () => {
    expect(linkIds("plain words", table)).toEqual(["plain words"]);
    expect(linkIds("", table)).toEqual([""]);
  });
});
