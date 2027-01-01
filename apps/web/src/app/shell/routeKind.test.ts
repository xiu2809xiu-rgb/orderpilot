import { describe, expect, it } from "vitest";
import { routeKindOf } from "./routeKind";

describe("routeKindOf", () => {
  it.each([
    ["/", "home"],
    ["/settings", "settings"],
    ["/settings/", "settings"],
    ["/orders", "list"],
    ["/master-data/customers", "list"],
    ["/orders/SO-0110", "record"],
    ["/master-data/customers/C-1001", "record"],
    ["/sprs", "list"],
    ["/sprs/SPR-1", "record"],
    ["/workflows/orders/SO-0110", "record"],
    ["/orders/new", "form"],
    ["/master-data/items/new", "form"],
    ["/orders/SO-0110/revised-po", "form"],
    ["/nowhere", "list"],
  ])("draws %s as a %s", (path, kind) => {
    expect(routeKindOf(path)).toBe(kind);
  });
});
