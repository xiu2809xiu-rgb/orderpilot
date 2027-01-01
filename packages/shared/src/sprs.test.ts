import { describe, expect, it } from "vitest";
import { SPR_SORT_COLUMNS, SPR_STATES, sprQuerySchema } from "./sprs.js";

describe("sprQuerySchema", () => {
  it("asks for the first page of everything, unsorted, when nothing is said", () => {
    expect(sprQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it("reads every filter and every sort as text from an address", () => {
    for (const state of SPR_STATES)
      expect(sprQuerySchema.parse({ state }).state).toBe(state);
    for (const sort of SPR_SORT_COLUMNS)
      expect(sprQuerySchema.parse({ sort, direction: "desc" }).sort).toBe(sort);
    expect(
      sprQuerySchema.parse({
        page: "2",
        pageSize: "50",
        search: " monitor ",
        brand: "HP",
        vendorNo: "V-0001",
        source: "stored",
      }),
    ).toEqual({
      page: 2,
      pageSize: 50,
      search: "monitor",
      brand: "HP",
      vendorNo: "V-0001",
      source: "stored",
    });
  });

  it.each([
    { state: "decided" },
    { state: "" },
    { sort: "unitCost" },
    { direction: "up" },
    { source: "real" },
    { page: 0 },
    { pageSize: 201 },
    { brand: "" },
    { search: "x".repeat(101) },
  ])("refuses %j", (query) => {
    expect(sprQuerySchema.safeParse(query).success).toBe(false);
  });
});
