import { expect, it } from "vitest";
import { NOTHING_CHOSEN, scopeOf } from "./scopeChoice";

const chosen = {
  ...NOTHING_CHOSEN,
  month: "2026-12",
  customer: { number: "C-0001", name: "Quillon Harbour Traders" },
  order: { number: "SO-0006", name: "Quillon Harbour Traders" },
};

it("is nothing until the kind in view has its choice", () => {
  expect(scopeOf(NOTHING_CHOSEN)).toBeNull();
  expect(scopeOf({ ...NOTHING_CHOSEN, kind: "order" })).toBeNull();
  // Each kind keeps its own: a vendor is not chosen because a customer is.
  expect(scopeOf({ ...chosen, kind: "vendor" })).toBeNull();
});

it("goes by the number, never by the name", () => {
  expect(scopeOf(chosen)).toEqual({ kind: "month", value: "2026-12" });
  expect(scopeOf({ ...chosen, kind: "customer" })).toEqual({
    kind: "customer",
    value: "C-0001",
  });
  expect(scopeOf({ ...chosen, kind: "order" })).toEqual({
    kind: "order",
    value: "SO-0006",
  });
});
