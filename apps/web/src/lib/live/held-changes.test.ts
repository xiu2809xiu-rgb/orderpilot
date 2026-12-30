import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { must } from "@/test/must";
import { HeldChanges } from "./held-changes";

// What the refresher does with them is in live-refresher.test.ts.

const RECORD = ["/api/v1/orders/SO-1"];

let client: QueryClient;
let held: HeldChanges;

function record(shown: unknown) {
  client.setQueryData(RECORD, shown);
  return must(client.getQueryCache().find({ queryKey: RECORD }));
}

beforeEach(() => {
  client = new QueryClient();
  held = new HeldChanges(client);
});

describe("HeldChanges", () => {
  it("tells whoever listens when a change comes and when it goes, and nobody who has stopped", () => {
    const query = record("old");
    const listens = vi.fn();
    const left = vi.fn();
    held.subscribe(listens);
    held.subscribe(left)();

    held.hold(query, { shown: "old", fresh: { data: "new" } });
    expect(listens).toHaveBeenCalledOnce();
    held.drop(query);
    expect(listens).toHaveBeenCalledTimes(2);
    expect(left).not.toHaveBeenCalled();
  });

  it("tells nobody when there was nothing to forget", () => {
    const query = record("old");
    const listens = vi.fn();
    held.subscribe(listens);
    held.drop(query);
    held.clear();
    held.showAll();
    expect(listens).not.toHaveBeenCalled();
  });

  it("gives each change another number, and 0 when none is left", () => {
    const query = record("old");
    expect(held.latest()).toBe(0);
    held.hold(query, { shown: "old", fresh: { data: "new" } });
    const first = held.latest();
    held.drop(query);
    expect(held.latest()).toBe(0);
    held.hold(query, { shown: "old", fresh: { data: "newer" } });
    expect(held.latest()).not.toBe(first);
    expect(held.latest()).not.toBe(0);
  });

  it("does not bring back an answer that the page has moved on from", () => {
    const query = record("old");
    held.hold(query, { shown: "old", fresh: { data: "new" } });
    client.setQueryData(RECORD, "newest");
    expect(held.of(query)).toBeUndefined();
    held.showAll();
    expect(client.getQueryData(RECORD)).toBe("newest");
    expect(held.latest()).toBe(0);
  });
});
