import { describe, expect, it } from "vitest";
import { changesRows } from "./changes-rows.js";

describe("changesRows", () => {
  it.each([
    ["create", { id: "1" }],
    ["update", { id: "1" }],
    ["upsert", { id: "1" }],
    ["delete", { id: "1" }],
    ["createMany", { count: 2 }],
    ["updateMany", { count: 1 }],
    ["deleteMany", { count: 1 }],
    ["createManyAndReturn", [{ id: "1" }]],
    ["updateManyAndReturn", [{ id: "1" }]],
  ])("is true for %s with rows", (operation, answer) => {
    expect(changesRows(operation, answer)).toBe(true);
  });

  it.each([
    ["createMany", { count: 0 }],
    ["updateMany", { count: 0 }],
    ["deleteMany", { count: 0 }],
    ["createManyAndReturn", []],
    ["updateManyAndReturn", []],
  ])("is false for %s that found nothing to change", (operation, answer) => {
    expect(changesRows(operation, answer)).toBe(false);
  });

  it.each([
    ["findUnique", { id: "1" }],
    ["findFirst", { id: "1" }],
    ["findMany", [{ id: "1" }]],
    ["count", 3],
    ["aggregate", { _sum: { count: 3 } }],
    ["groupBy", [{ role: "SUPPORT" }]],
  ])("is false for %s, which only reads", (operation, answer) => {
    expect(changesRows(operation, answer)).toBe(false);
  });

  // Prisma gives none of these today. Telling too often costs a page one request, and telling too little leaves it old.
  it.each([[null], [3], ["ok"], [{ rows: 0 }]])(
    "is true for a call for many rows that answers %j, which says nothing of how many",
    (answer) => {
      expect(changesRows("updateMany", answer)).toBe(true);
    },
  );

  it("does not mistake a record's own count for the number of rows", () => {
    expect(changesRows("update", { id: "1", count: 0 })).toBe(true);
  });
});
