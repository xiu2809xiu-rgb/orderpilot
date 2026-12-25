import { describe, expect, it } from "vitest";
import { distinctInOrder, onlyRequested } from "./stock-selection.js";

const level = (itemNo: string) => ({
  itemNo,
  inventory: "1",
  qtyOnSalesOrder: "0",
  qtyOnPurchOrder: "0",
});

describe("stock selection", () => {
  it("keeps each number once, in the order it first appears", () => {
    expect(distinctInOrder(["b", "a", "b", "c", "a"])).toEqual(["b", "a", "c"]);
  });

  it("answers the requested levels in the requested order and leaves out what is not there", () => {
    const levels = [level("a"), level("b"), level("c")];
    expect(
      onlyRequested(levels, ["c", "x", "a", "c"]).map((l) => l.itemNo),
    ).toEqual(["c", "a"]);
    expect(onlyRequested(levels, [])).toEqual([]);
  });
});
