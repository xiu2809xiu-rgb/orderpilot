import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoEmail } from "../../src/auth/demo-accounts.js";
import { ConflictError } from "../../src/common/domain-error.js";
import { Database } from "../../src/database/database.js";
import type { HandoffPerson } from "../../src/modules/orders/domain/order-handoff.js";
import type { OrderActor } from "../../src/modules/workflows/domain/order-state-machine.js";
import {
  describeSprHandoffContract,
  sprSubmittedFact,
} from "../../src/modules/workflows/domain/spr-handoff.contract.js";
import {
  SprHandoff,
  type SprSubmitted,
} from "../../src/modules/workflows/domain/spr-handoff.js";
import { SprStateMachine } from "../../src/modules/workflows/domain/spr-state-machine.js";
import { stockSprOf } from "../../src/modules/workflows/domain/stock-spr.js";
import { StockSprRepository } from "../../src/modules/workflows/stock-spr.repository.js";
import { WorkflowSprHandoff } from "../../src/modules/workflows/workflow-spr-handoff.js";
import { WorkflowsModule } from "../../src/modules/workflows/workflows.module.js";
import { UserRepository } from "../../src/users/user.repository.js";
import { resetTestData } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

const machine = new SprStateMachine();

describe("area 2's SPR handoff, on the test database (#251, point 1)", () => {
  let t: TestContext;
  let database: Database;
  let handoff: SprHandoff;
  let sprs: StockSprRepository;
  let productManager: HandoffPerson;
  let coordinator: OrderActor;
  let approver: OrderActor;
  let serial = 0;

  /** A new number, far above what the seed takes. */
  function freshRecordNo(): string {
    serial += 1;
    return `SPR-20270104-${String(7000 + serial)}`;
  }

  const factOf = (no: string, changes: Partial<SprSubmitted> = {}) =>
    sprSubmittedFact(no, productManager, changes);
  const submit = (no: string, changes: Partial<SprSubmitted> = {}) =>
    database.transaction(() => handoff.submitted(factOf(no, changes)));

  async function read(no: string) {
    const stored = await sprs.find(no);
    if (!stored) throw new Error(`${no} is not stored`);
    return stored;
  }

  /** As the coordinator and an approver will do it: routed, then rejected. */
  async function reject(no: string): Promise<void> {
    const at = new Date("2027-01-04T03:00:00.000Z");
    const first = await read(no);
    const routed = { byUserId: idOf(coordinator), by: coordinator.name };
    await sprs.save(
      first,
      machine.apply(first.state, { type: "ROUTED" }, coordinator, at),
      { ...first.spr, routed: { ...routed, at: at.toISOString() } },
    );
    const second = await read(no);
    const comment = "Cover is enough";
    const decision = { byUserId: idOf(approver), by: approver.name, comment };
    await sprs.save(
      second,
      machine.apply(
        second.state,
        { type: "REJECTED", reason: comment },
        approver,
        at,
      ),
      {
        ...second.spr,
        decision: { ...decision, outcome: "rejected", at: at.toISOString() },
      },
    );
  }

  const auditRows = (no: string) =>
    database.client.auditEvent.findMany({
      where: { entityType: "Spr", entityId: no },
      orderBy: { sequence: "asc" },
      select: {
        action: true,
        actorUserId: true,
        actorRole: true,
        summary: true,
        changes: true,
        ip: true,
        traceId: true,
      },
    });
  const events = (no: string) =>
    database.client.workflowEvent.count({
      where: { instance: { orderRef: no } },
    });

  beforeAll(async () => {
    await resetTestData();
    t = await createTestContext();
    database = t.app.get(Database);
    sprs = t.app.get(StockSprRepository);
    handoff = t.app.select(WorkflowsModule).get(SprHandoff, { strict: true });
    const users = t.app.get(UserRepository);
    const userOf = async (role: "PRODUCT_MANAGER" | "SUPPORT" | "APPROVER") => {
      const user = await users.findByEmail(demoEmail(role));
      if (!user) throw new Error(`No demo ${role}`);
      return { userId: user.id, name: user.displayName, role };
    };
    productManager = await userOf("PRODUCT_MANAGER");
    coordinator = { kind: "user", ...(await userOf("SUPPORT")) };
    approver = { kind: "user", ...(await userOf("APPROVER")) };
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  it("is area 2's class, and leaves the module for the SPR form's to use", () => {
    expect(handoff).toBeInstanceOf(WorkflowSprHandoff);
    expect(Reflect.getMetadata("exports", WorkflowsModule)).toContain(
      SprHandoff,
    );
  });

  describeSprHandoffContract("area 2's WorkflowSprHandoff", () => ({
    handoff,
    productManager,
    freshRecordNo,
    submissionKept: async (no) =>
      (await sprs.find(no))?.spr.submissionNo ?? null,
    reject,
    caller: {
      transaction: (work) => database.transaction(work),
      // Any row of the caller's own will do.
      write: async (marker) => {
        await database.client.workflowTaskSla.create({
          data: {
            taskKind: marker,
            dueAfterMinutes: 2,
            remindBeforeMinutes: 1,
            escalateAfterMinutes: 1,
            escalateToRole: "MANAGEMENT",
          },
        });
      },
      isWritten: async (marker) =>
        (await database.client.workflowTaskSla.count({
          where: { taskKind: marker },
        })) === 1,
    },
  }));

  it("keeps everything that was submitted, and starts with the coordinator", async () => {
    const no = freshRecordNo();
    await submit(no);
    const { recordNo, request, ...submission } = factOf(no);
    const stored = await read(recordNo);

    expect(stored.spr).toEqual(stockSprOf(submission));
    expect(stored.state).toEqual({
      status: "WithCoordinator",
      raisedByUserId: productManager.userId,
      decidedByUserId: null,
      enteredAt: "2027-01-04T02:00:00.000Z",
    });
    // The request is the audit row's, and no part of the SPR.
    const row = await database.client.workflowRecord.findUniqueOrThrow({
      where: { recordNo: no },
    });
    expect(JSON.stringify(row.data)).not.toContain(request.traceId);
  });

  it("writes one audit row for each submission it takes, and names no cost in it", async () => {
    const no = freshRecordNo();
    const request = { ip: "203.0.113.7", traceId: "spr-handoff-audit" };
    await submit(no, { request });
    await submit(no, { request });
    await reject(no);
    await submit(no, { request, submissionNo: 2 });

    const rows = await auditRows(no);
    expect(rows.map((row) => [row.action, row.changes])).toEqual([
      [
        "workflows.spr.submitted",
        { submissionNo: 1, from: null, to: "WithCoordinator" },
      ],
      [
        "workflows.spr.submitted",
        { submissionNo: 2, from: "Rejected", to: "WithCoordinator" },
      ],
    ]);
    expect(rows[0]).toMatchObject({
      actorUserId: productManager.userId,
      actorRole: "PRODUCT_MANAGER",
      ...request,
      summary: `${productManager.name} submitted ${no}`,
    });
    expect(JSON.stringify(rows)).not.toMatch(/13\.13|91\.91/);
  });

  it("starts a new round with a correction, which nobody has routed or decided", async () => {
    const no = freshRecordNo();
    await submit(no);
    await reject(no);
    expect((await read(no)).spr.decision).not.toBeNull();
    await submit(no, { submissionNo: 2, quantity: "5" });

    const { state, spr } = await read(no);
    expect(state).toMatchObject({
      status: "WithCoordinator",
      decidedByUserId: null,
    });
    expect(spr).toMatchObject({
      submissionNo: 2,
      quantity: "5",
      amount: "65.65",
      routed: null,
      decision: null,
    });
  });

  it("says in plain words why a correction cannot be taken", async () => {
    const no = freshRecordNo();
    await submit(no);
    await expect(submit(no, { submissionNo: 2 })).rejects.toThrow(
      "Only a rejected SPR can be corrected and sent again. Reload it to see where it is.",
    );
    await expect(submit(no, { submissionNo: 3 })).rejects.toThrow(
      "An earlier submission of this SPR is missing, so this one cannot be taken.",
    );
    const other = { ...productManager, role: "SUPPORT" as const };
    await expect(submit(no, { submittedBy: other })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Only a product manager can submit an SPR.",
    });
    // The caller writes a refusal's audit row, once its own write is rolled back.
    await expect(auditRows(no)).resolves.toHaveLength(1);
  });

  it("takes one of two corrections sent at the same moment", async () => {
    const no = freshRecordNo();
    await submit(no);
    await reject(no);
    const before = await events(no);
    const sent = await Promise.allSettled([
      submit(no, { submissionNo: 2, quantity: "5" }),
      submit(no, { submissionNo: 2, quantity: "6" }),
    ]);

    const applied = sent.filter(
      (one) => one.status === "fulfilled" && one.value.effect === "applied",
    );
    expect(applied).toHaveLength(1);
    // The other came a moment late, as a repeat, or lost the race and is refused.
    for (const one of sent) {
      if (one.status === "rejected") {
        expect(one.reason).toBeInstanceOf(ConflictError);
      }
    }
    await expect(events(no)).resolves.toBe(before + 1);
    await expect(auditRows(no)).resolves.toHaveLength(2);
  });

  it("refuses a correction of an SPR that moved since it was read, and stores nothing of it", async () => {
    const no = freshRecordNo();
    await submit(no);
    await reject(no);
    const stale = await read(no);
    await submit(no, { submissionNo: 2, quantity: "5" });
    // What a second call does that read the SPR before the first one's write.
    const late = Object.create(sprs, {
      find: { value: () => Promise.resolve(stale) },
    }) as StockSprRepository;
    const slow = Object.create(handoff, {
      sprs: { value: late },
    }) as SprHandoff;

    await expect(
      slow.submitted(factOf(no, { submissionNo: 2, quantity: "6" })),
    ).rejects.toThrow("Someone else moved this SPR first.");
    expect((await read(no)).spr.quantity).toBe("5");
    await expect(auditRows(no)).resolves.toHaveLength(2);
  });

  it("refuses a sample's number, whose SPR belongs to its order", async () => {
    const sample = await database.client.workflowRecord.findFirstOrThrow({
      where: { recordType: "SPR", instance: { status: "AwaitingSpr" } },
    });
    await expect(submit(sample.recordNo)).rejects.toThrow(
      `The number ${sample.recordNo} is already in use.`,
    );
    await expect(auditRows(sample.recordNo)).resolves.toEqual([]);
  });

  it("never stores an SPR that could not be read back", async () => {
    const no = freshRecordNo();
    await expect(submit(no, { neededBy: "soon" })).rejects.toThrow();
    await expect(sprs.find(no)).resolves.toBeNull();
    await expect(auditRows(no)).resolves.toEqual([]);
  });

  it("starts nothing on an order", async () => {
    const statuses = () =>
      database.client.workflowInstance.findMany({
        where: { definition: { key: "sales-order" } },
        select: { orderRef: true, status: true, version: true },
        orderBy: { orderRef: "asc" },
      });
    const before = await statuses();
    const no = freshRecordNo();
    await submit(no);
    await reject(no);
    await submit(no, { submissionNo: 2 });
    expect(await statuses()).toEqual(before);
  });
});

function idOf(actor: OrderActor): string {
  if (actor.kind !== "user") throw new Error("Not a person");
  return actor.userId;
}
