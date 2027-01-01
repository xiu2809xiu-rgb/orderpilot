import type { OrderFlow } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { waitsForRevisedPo } from "./waitsForRevisedPo";

const flow = (stockCheck: OrderFlow["stockCheck"]) =>
  ({ stockCheck }) as unknown as OrderFlow;
const check = (stockCoversOrder: boolean | null, cancellable: boolean) =>
  flow({ stockCoversOrder, lines: [], cancellable });

describe("whether an order waits for a revised PO", () => {
  it("does while the short-stock hold alone keeps it", () => {
    expect(waitsForRevisedPo(check(false, true))).toBe(true);
  });

  it.each([
    ["is not answered yet", check(null, false)],
    ["found enough stock", check(true, false)],
    [
      "found it short, and another hold keeps the order too",
      check(false, false),
    ],
    ["no longer stands", flow(null)],
    ["was never asked for", flow(undefined)],
  ])("does not when the stock check %s", (_, given) => {
    expect(waitsForRevisedPo(given)).toBe(false);
  });

  it("does not while the workflow's record is not here", () => {
    expect(waitsForRevisedPo(undefined)).toBe(false);
  });
});
