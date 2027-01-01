import { describe, expect, it, vi } from "vitest";
import type { StockSprRepository } from "./stock-spr.repository.js";
import { WorkflowSprStatusReader } from "./workflow-spr-status-reader.js";

describe("WorkflowSprStatusReader", () => {
  it("asks the database nothing about an empty list, and once about many", async () => {
    const findStates = vi.fn(() => Promise.resolve([]));
    const reader = new WorkflowSprStatusReader({
      findStates,
    } as unknown as StockSprRepository);

    await expect(reader.standingOf([])).resolves.toEqual(new Map());
    expect(findStates).not.toHaveBeenCalled();

    const many = ["SPR-20270104-0001", "SPR-20270104-0002"];
    await expect(reader.standingOf(many)).resolves.toEqual(new Map());
    expect(findStates.mock.calls).toEqual([[many]]);
  });
});
