import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MasterDataModule } from "../../src/modules/master-data/master-data.module.js";
import {
  SprStateMachine,
  type SprCommand,
} from "../../src/modules/workflows/domain/spr-state-machine.js";
import { OrderStatusModule } from "../../src/modules/workflows/order-status.module.js";
import { SprTaskService } from "../../src/modules/workflows/spr-task.service.js";
import {
  WorkflowSprStatusReader,
  type SprStanding,
} from "../../src/modules/workflows/workflow-spr-status-reader.js";
import { resetTestData } from "../support/reset.js";
import { SprFlowHarness } from "../support/spr-flow-harness.js";

/** What P-60's list of SPRs and the item page read of this flow (#251, point 1). */
describe("who holds each SPR", () => {
  let h: SprFlowHarness;
  let reader: WorkflowSprStatusReader;

  beforeAll(async () => {
    h = await SprFlowHarness.start("off");
    reader = h.t.app
      .select(OrderStatusModule)
      .get(WorkflowSprStatusReader, { strict: true });
  }, 60_000);
  afterAll(async () => {
    await h.t.close();
    await resetTestData();
  });

  async function standing(no: string): Promise<SprStanding> {
    const found = (await reader.standingOf([no])).get(no);
    if (!found) throw new Error(`${no} has no standing`);
    return found;
  }

  /** Places the vendor PO, or takes that back, which no route does yet (P-101). */
  async function move(no: string, command: SprCommand): Promise<void> {
    const stored = await h.read(no);
    const by = h.personOf("PRODUCT_MANAGER");
    const result = new SprStateMachine().apply(
      stored.state,
      command,
      { kind: "user", ...by, role: "PRODUCT_MANAGER" },
      new Date(),
    );
    await h.sprs.save(stored, result, stored.spr);
    await h.t.app.get(SprTaskService).follow(no, result);
  }

  /** The one open task of an SPR, and when it last moved, as the database has them. */
  async function openTaskOf(no: string) {
    const tasks = await h.database.client.workflowTask.findMany({
      where: { recordNo: no, status: "OPEN" },
      select: { dueAt: true, assigneeRole: true },
    });
    expect(tasks.length).toBeLessThanOrEqual(1);
    return tasks[0] ?? null;
  }

  async function expectStanding(
    no: string,
    expected: Pick<SprStanding, "stage" | "decision" | "heldBy" | "open">,
  ): Promise<void> {
    const task = await openTaskOf(no);
    const last = await h.database.client.workflowEvent.findFirstOrThrow({
      where: { instance: { orderRef: no } },
      // By its id, in the order they were written: the test submits with a date
      // of its own, and the other moves are made now.
      orderBy: { id: "desc" },
    });
    const found = await standing(no);
    // Exactly these, so that a cost can never come along unnoticed.
    expect(found).toEqual({
      ...expected,
      since: last.occurredAt.toISOString(),
      dueAt: task?.dueAt.toISOString() ?? null,
    });
    expect(found.heldBy).toBe(task?.assigneeRole ?? null);
    // The record keeps the decision too. The two never tell different stories.
    expect(found.decision).toBe(
      (await h.read(no)).spr.decision?.outcome ?? null,
    );
  }

  it("follows an SPR from the coordinator to its vendor PO", async () => {
    const no = await h.submitted();
    await expectStanding(no, {
      stage: "with-coordinator",
      decision: null,
      heldBy: "SUPPORT",
      open: true,
    });
    await h.taken("SUPPORT", no, "route");
    await expectStanding(no, {
      stage: "with-approvers",
      decision: null,
      heldBy: "APPROVER",
      open: true,
    });
    await h.taken("APPROVER", no, "approve");
    await expectStanding(no, {
      stage: "decided",
      decision: "approved",
      heldBy: "SUPPORT",
      open: true,
    });
    await h.taken("SUPPORT", no, "hand-back");
    const handedBack = {
      stage: "handed-back",
      decision: "approved",
      heldBy: "PRODUCT_MANAGER",
      open: true,
    } as const;
    await expectStanding(no, handedBack);
    await move(no, { type: "VENDOR_PO_PLACED" });
    await expectStanding(no, {
      stage: "ordered",
      decision: "approved",
      heldBy: null,
      open: false,
    });
    await move(no, { type: "PLACEMENT_UNDONE" });
    await expectStanding(no, handedBack);
  });

  it("tells a rejected SPR from an approved one, and forgets the decision in a new round", async () => {
    const no = await h.decided("reject");
    const rejected = {
      stage: "decided",
      decision: "rejected",
      heldBy: "PRODUCT_MANAGER",
      open: true,
    } as const;
    await expectStanding(no, rejected);

    await h.taken("APPROVER", no, "undo");
    await expectStanding(no, {
      stage: "with-approvers",
      decision: null,
      heldBy: "APPROVER",
      open: true,
    });

    await h.taken("APPROVER", no, "reject");
    await h.submitted({ recordNo: no, submissionNo: 2 });
    await expectStanding(no, {
      stage: "with-coordinator",
      decision: null,
      heldBy: "SUPPORT",
      open: true,
    });
  });

  it("is over for a withdrawn SPR, which keeps the rejection it had", async () => {
    const early = await h.submitted();
    const late = await h.decided("reject");
    for (const no of [early, late]) {
      await h.taken("PRODUCT_MANAGER", no, "withdraw");
      await expectStanding(no, {
        stage: "withdrawn",
        decision: no === late ? "rejected" : null,
        heldBy: null,
        open: false,
      });
    }
  });

  it("answers for many at once, and leaves out a draft's number and a sample's", async () => {
    const sample = syntheticDataset().sprs[0];
    if (!sample) throw new Error("The dataset has no SPRs");
    const waiting = await h.submitted();
    const approved = await h.decided("approve");
    const draft = "SPR-20270104-9997";

    const found = await reader.standingOf([
      approved,
      draft,
      waiting,
      sample.recordNo,
      waiting,
    ]);

    expect([...found.keys()].sort()).toEqual([waiting, approved].sort());
    expect(found.get(waiting)).toEqual(await standing(waiting));
    expect(found.get(approved)).toEqual(await standing(approved));
    expect(found.get(waiting)?.stage).toBe("with-coordinator");
    expect(found.get(approved)?.decision).toBe("approved");
  });

  it("is never an order's, whose number is no SPR's", async () => {
    const order = await h.database.client.workflowInstance.findFirstOrThrow({
      where: { definition: { key: "sales-order" } },
      select: { orderRef: true },
    });
    await expect(reader.standingOf([order.orderRef])).resolves.toEqual(
      new Map(),
    );
  });

  it("is there for master data, whose item page cannot import the workflows", () => {
    expect(Reflect.getMetadata("exports", OrderStatusModule)).toContain(
      WorkflowSprStatusReader,
    );
    expect(Reflect.getMetadata("imports", MasterDataModule)).toContain(
      OrderStatusModule,
    );
  });
});
