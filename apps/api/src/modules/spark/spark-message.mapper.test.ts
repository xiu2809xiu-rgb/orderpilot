import { describe, expect, it } from "vitest";
import { opensOf } from "./spark-message.mapper.js";

describe("the stored places of an answer", () => {
  it("drops alone a place this version does not know, and keeps the rest", () => {
    expect(
      opensOf([
        { place: "messages" },
        { place: "orders" },
        { place: "order", id: "//example.test" },
        "orders",
        { place: "order", id: "SO-0001", tab: "checks" },
      ]),
    ).toEqual([
      { place: "orders" },
      { place: "order", id: "SO-0001", tab: "checks" },
    ]);
  });

  it("gives at most three, and none for a column that is not a list", () => {
    const four = ["home", "orders", "items", "tasks"].map((place) => ({
      place,
    }));
    expect(opensOf(four)).toHaveLength(3);
    expect(opensOf({ place: "orders" })).toEqual([]);
    expect(opensOf(null)).toEqual([]);
  });
});
