import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it, vi } from "vitest";
import { maskFlow } from "./domain/flow-view.js";
import type { RecordedMove } from "./domain/recorded-move.js";
import { MockWorkflowReadModel } from "./mock-workflow-read-model.js";
import { OrderRecordReader } from "./order-record-reader.js";
import type { OrderWorkflowRepository } from "./order-workflow.repository.js";
import type { WorkflowsService } from "./workflows.service.js";

const dataset = createSyntheticDataset();
const model = new MockWorkflowReadModel(() => dataset);

const packed: RecordedMove = {
  type: "PACKING_STARTED",
  at: new Date("2026-11-02T03:00:00Z"),
  person: "Hafiz Rahman",
  reason: null,
  data: {},
};

function readerOf(flow: (orderNo: string, viewer: string) => unknown) {
  const movesOf = vi.fn(() => Promise.resolve([packed]));
  const reader = new OrderRecordReader(
    { flow } as unknown as WorkflowsService,
    model,
    { movesOf } as unknown as OrderWorkflowRepository,
  );
  return { reader, movesOf };
}

describe("what is on record of an order", () => {
  it("is its flow masked for the role that asks, its own story, and every move since", async () => {
    const orderNo = dataset.payments[0]?.orderNo ?? "";
    const drawn = await model.flowOf(orderNo);
    if (drawn === null) throw new Error("A paid sample has a workflow");
    // The page's timeline goes on with lines of its own, which are no record.
    const shown = { ...maskFlow(drawn, "WAREHOUSE"), timeline: [] };
    const flow = vi.fn(() => Promise.resolve(shown));
    const { reader, movesOf } = readerOf(flow);
    expect(await reader.of(orderNo, "WAREHOUSE")).toEqual({
      flow: shown,
      before: drawn.timeline,
      moves: [packed],
    });
    expect(drawn.timeline.length).toBeGreaterThan(1);
    expect(flow).toHaveBeenCalledWith(orderNo, "WAREHOUSE");
    expect(movesOf).toHaveBeenCalledWith(orderNo);
  });

  it("is nothing for an order that no workflow runs, and nothing more is asked", async () => {
    const flow = vi.fn();
    const { reader, movesOf } = readerOf(flow);
    expect(await reader.of("SO-9999", "SUPPORT")).toBeNull();
    expect(flow).not.toHaveBeenCalled();
    expect(movesOf).not.toHaveBeenCalled();
  });
});
