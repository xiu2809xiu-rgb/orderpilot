import type { SparkSource } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { foundPapersOf } from "./foundPapers";
import { foundPaper } from "./sparkTestKit";

const read = (id: string, page: number): SparkSource => ({
  kind: "document",
  id,
  label: `Document ${id}.pdf, page ${String(page)}`,
  page,
});
const ORDER: SparkSource = {
  kind: "order",
  id: "SO-0006",
  label: "Order SO-0006",
};

/** Each list as what it was searched by, whether it only comes close, and its papers with their pages. */
const listsIn = (sources: readonly SparkSource[]) =>
  foundPapersOf(sources).lists.map(({ searchedBy, close, papers }) => [
    searchedBy,
    close,
    papers.map(({ id, pages }) => [id, pages]),
  ]);

describe("what an answer lists, and what else it looked at", () => {
  it("keeps the order of the search, and leaves the rest as it was", () => {
    const sources = [ORDER, read("c", 1), foundPaper("b"), foundPaper("a")];
    expect(listsIn(sources)).toEqual([
      [
        undefined,
        false,
        [
          ["b", []],
          ["a", []],
        ],
      ],
    ]);
    expect(foundPapersOf(sources).others).toEqual([ORDER, read("c", 1)]);
  });

  it("has a list for each of several searches, and keeps what only comes close apart", () => {
    const lists = { type: "PACKING_LIST" } as const;
    const narrow = { ...lists, search: "PO 4500124" };
    const sources = [
      foundPaper("b", { searchedBy: narrow, close: true }),
      foundPaper("b", { searchedBy: lists }),
      foundPaper("a", { searchedBy: lists }),
    ];
    expect(listsIn(sources)).toEqual([
      [narrow, true, [["b", []]]],
      [
        lists,
        false,
        [
          ["b", []],
          ["a", []],
        ],
      ],
    ]);
    const keys = foundPapersOf(sources).lists.map(({ key }) => key);
    expect(new Set(keys).size).toBe(2);
  });

  it("gives a paper that was found and read its pages, where it is named first", () => {
    const sources = [
      read("a", 2),
      read("a", 1),
      read("b", 3),
      foundPaper("a", { searchedBy: { search: "PK-5512" } }),
      foundPaper("a", { searchedBy: {} }),
    ];
    expect(listsIn(sources)).toEqual([
      [{ search: "PK-5512" }, false, [["a", [2, 1]]]],
      [{}, false, [["a", []]]],
    ]);
    expect(foundPapersOf(sources).others).toEqual([read("b", 3)]);
  });

  it("does not take a record of another kind for the paper that has the same id", () => {
    const order: SparkSource = { kind: "order", id: "a", label: "Order a" };
    const sources = [order, foundPaper("a")];
    expect(listsIn(sources)).toEqual([[undefined, false, [["a", []]]]]);
    expect(foundPapersOf(sources).others).toEqual([order]);
  });

  it("lists nothing for an answer that found no paper", () => {
    expect(foundPapersOf([ORDER])).toEqual({ lists: [], others: [ORDER] });
    expect(foundPapersOf([])).toEqual({ lists: [], others: [] });
  });
});
