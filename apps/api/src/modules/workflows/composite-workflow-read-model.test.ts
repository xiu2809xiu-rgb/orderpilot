import type { UnmaskedOrderFlow } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { CompositeWorkflowReadModel } from "./composite-workflow-read-model.js";
import type { StoredWorkflowReadModel } from "./stored-workflow-read-model.js";
import type { WorkflowReadModel } from "./workflow-read-model.js";
import type { RoleTask } from "./workflow-task.repository.js";

/** Each half answers with a mark saying it was the one asked. */
function composite() {
  const asked: string[] = [];
  const mark = (who: string, no: string) => {
    asked.push(`${who} ${no}`);
    return Promise.resolve(null);
  };
  const samples = {
    flowOf: (no: string) => mark("samples", no),
    describe: (task: RoleTask) => mark("samples", task.orderRef),
  } as unknown as WorkflowReadModel;
  const stored = {
    flowOf: (no: string) => mark("stored", no),
    describe: (task: RoleTask) => mark("stored", task.orderRef),
  } as unknown as StoredWorkflowReadModel;
  return { asked, model: new CompositeWorkflowReadModel(samples, stored) };
}

const taskOn = (orderRef: string) => ({ orderRef }) as RoleTask;

describe("CompositeWorkflowReadModel", () => {
  it("sends a sample's number to the samples and a stored number to the stored model", async () => {
    const { asked, model } = composite();
    const flows: (UnmaskedOrderFlow | null)[] = await Promise.all([
      model.flowOf("SO-0001"),
      model.flowOf("SO-20261213-0001"),
    ]);
    expect(flows).toEqual([null, null]);
    expect(asked).toEqual(["samples SO-0001", "stored SO-20261213-0001"]);
  });

  it("does the same for a task's row", async () => {
    const { asked, model } = composite();
    await model.describe(taskOn("SO-0003"), new Date());
    await model.describe(taskOn("SO-20261213-0002"), new Date());
    // An SPR raised from stock has a flow of its own, under its own number.
    await model.describe(taskOn("SPR-20270104-0001"), new Date());
    expect(asked).toEqual([
      "samples SO-0003",
      "stored SO-20261213-0002",
      "stored SPR-20270104-0001",
    ]);
  });

  it("does not take a number that only starts like a stored one for one", async () => {
    // `SO-2026` is not a record number: it needs a date and a sequence.
    const { asked, model } = composite();
    await model.flowOf("SO-2026");
    expect(asked).toEqual(["samples SO-2026"]);
  });
});
