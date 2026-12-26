import type {
  OrderSource,
  UnmaskedWorkflowTask,
  WorkflowTask,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { DocumentConfigRepository } from "./document-config.repository.js";
import { MockApprovalPolicy } from "./mock/mock-approval-policy.js";
import type { SprRecordRepository } from "./spr-record.repository.js";
import type { SprRoutingService } from "./spr-routing.service.js";
import type { WorkflowReadModel } from "./workflow-read-model.js";
import type {
  RoleTask,
  WorkflowTaskRepository,
} from "./workflow-task.repository.js";
import { WorkflowsService } from "./workflows.service.js";

const AT = new Date("2026-12-27T01:00:00Z");
const idOf = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function task(
  n: number,
  over: Partial<UnmaskedWorkflowTask> = {},
): UnmaskedWorkflowTask {
  return {
    id: idOf(n),
    kind: "SEND_PI",
    title: "Send the PI",
    assigneeRole: "SUPPORT",
    orderNo: "SO-0001",
    ref: null,
    status: "OPEN",
    createdAt: AT.toISOString(),
    dueAt: AT.toISOString(),
    overdue: false,
    ...over,
  };
}

const row = (n: number, orderRef: string): RoleTask => ({
  id: idOf(n),
  orderRef,
  kind: "SEND_PI",
  title: "Send the PI",
  assigneeRole: "SUPPORT",
  createdAt: AT,
  dueAt: AT,
  open: true,
});

/** The samples the read model lists, and the rows of the task table. */
function serviceOver(
  samples: UnmaskedWorkflowTask[],
  rows: RoleTask[],
  described: (row: RoleTask) => UnmaskedWorkflowTask,
) {
  const model = {
    tasksFor: () => Promise.resolve(samples),
    taskById: (id: string) =>
      Promise.resolve(samples.find((sample) => sample.id === id) ?? null),
    describe: (each: RoleTask) => Promise.resolve(described(each)),
  } as unknown as WorkflowReadModel;
  return new WorkflowsService(
    model,
    new MockApprovalPolicy(),
    {} as unknown as DocumentConfigRepository,
    {
      settled: () => Promise.resolve(new Set<string>()),
    } as unknown as SprRecordRepository,
    {} as unknown as SprRoutingService,
    {
      forRole: () => Promise.resolve(rows),
    } as unknown as WorkflowTaskRepository,
  );
}

const ordersOf = (items: readonly WorkflowTask[]) =>
  items.map((item) => item.orderNo).sort();

describe("the tasks of stored orders, apart from the samples' (#703)", () => {
  const service = serviceOver(
    [task(1), task(2, { orderNo: "SO-0002", overdue: true })],
    [row(3, "SO-20261227-0001"), row(4, "SO-0009")],
    (each) =>
      task(each.id === idOf(3) ? 3 : 4, {
        orderNo: each.orderRef,
        overdue: each.orderRef === "SO-20261227-0001",
      }),
  );
  const list = (source?: OrderSource, over: object = {}) =>
    service.tasks(
      "SUPPORT",
      { page: 1, pageSize: 25, ...(source ? { source } : {}), ...over },
      "SUPPORT",
    );

  it("counts a stored order's task, and not one the machine opened on a sample", async () => {
    const { items, meta } = await list("stored");
    expect(ordersOf(items)).toEqual(["SO-20261227-0001"]);
    expect(meta).toMatchObject({ total: 1, samples: 3 });
  });

  it("lists the samples alone, and both together when nothing is asked", async () => {
    const samples = await list("sample");
    expect(ordersOf(samples.items)).toEqual(["SO-0001", "SO-0002", "SO-0009"]);
    expect(samples.meta).toMatchObject({ total: 3, samples: 3 });
    const both = await list();
    expect(both.meta).toMatchObject({ total: 4, samples: 3 });
  });

  it("counts the samples under the same filters, whatever the page holds", async () => {
    const late = await list("stored", { overdue: "true" });
    expect(late.meta).toMatchObject({ total: 1, samples: 1 });
    const beyond = await list(undefined, { page: 9 });
    expect(beyond.items).toEqual([]);
    expect(beyond.meta).toMatchObject({ total: 4, samples: 3 });
  });

  it("takes a task that names no order for a stored one, since every sample names its order", async () => {
    const fromStock = serviceOver([], [row(5, "unused")], () =>
      task(5, {
        orderNo: null,
        ref: { recordNo: "SPR-20261227-0001", navisionNo: null },
      }),
    );
    const { meta } = await fromStock.tasks(
      "SUPPORT",
      { page: 1, pageSize: 25, source: "stored" },
      "SUPPORT",
    );
    expect(meta).toMatchObject({ total: 1, samples: 0 });
  });
});
