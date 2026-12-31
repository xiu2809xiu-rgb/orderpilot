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

describe("what an answer lists, and what else it looked at", () => {
  it("keeps the order of the search, and leaves the rest as it was", () => {
    const [first, second] = [foundPaper("a"), foundPaper("b")];
    const { papers, others } = foundPapersOf([
      ORDER,
      read("c", 1),
      second,
      first,
    ]);
    expect(papers.map(({ id }) => id)).toEqual(["b", "a"]);
    expect(papers.map(({ pages }) => pages)).toEqual([[], []]);
    expect(others).toEqual([ORDER, read("c", 1)]);
  });

  it("gives a paper that was found and read its pages, and names it once", () => {
    const { papers, others } = foundPapersOf([
      read("a", 2),
      read("a", 1),
      read("b", 3),
      foundPaper("a"),
    ]);
    expect(papers.map(({ id, pages }) => ({ id, pages }))).toEqual([
      { id: "a", pages: [2, 1] },
    ]);
    expect(others).toEqual([read("b", 3)]);
  });

  it("does not take a record of another kind for the paper that has the same id", () => {
    const order: SparkSource = { kind: "order", id: "a", label: "Order a" };
    const { papers, others } = foundPapersOf([order, foundPaper("a")]);
    expect(papers.map(({ id, pages }) => ({ id, pages }))).toEqual([
      { id: "a", pages: [] },
    ]);
    expect(others).toEqual([order]);
  });

  it("lists nothing for an answer that found no paper", () => {
    expect(foundPapersOf([ORDER])).toEqual({ papers: [], others: [ORDER] });
    expect(foundPapersOf([])).toEqual({ papers: [], others: [] });
  });
});
