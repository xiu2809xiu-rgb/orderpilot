import {
  API_BASE_PATH,
  ROLES,
  itemResponseSchema,
  recordDay,
  sprListSchema,
  sprSourceOf,
  type Role,
  type SprRow,
  type SprState,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Database } from "../../src/database/database.js";
import { runSeed } from "../../src/database/seed/run-seed.js";
import { RecordNumberService } from "../../src/modules/workflows/record-number.service.js";
import {
  sprResponseSchema,
  taskListResponseSchema,
} from "../../src/modules/workflows/workflows.schemas.js";
import { call, demoSignIn, type Browser } from "../support/auth.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const S = `${API_BASE_PATH}/sprs`;
const W = `${API_BASE_PATH}/workflows`;
const SAMPLES = syntheticDataset().sprs;
type Sample = (typeof SAMPLES)[number];
const samplesAt = (status: Sample["status"]): readonly Sample[] =>
  SAMPLES.filter((spr) => spr.status === status);
/** One moment for a whole run, so a midnight in the middle changes no day. */
const NOW = new Date();

const sentSchema = z.union([
  z.string(),
  z.object({ text: z.string() }).transform(({ text }) => text),
]);
/** The SQL that a call sends to the database. */
async function sqlOf(run: () => Promise<unknown>): Promise<string[]> {
  const query = vi.spyOn(pg.Client.prototype, "query");
  try {
    await run();
    return query.mock.calls.map((sent: unknown[]) => sentSchema.parse(sent[0]));
  } finally {
    query.mockRestore();
  }
}

/** A sample by its place, so that a data set with too few of them fails here and says so. */
function pick(samples: readonly Sample[], place: number): Sample {
  const spr = samples[place];
  if (!spr) throw new Error("the data set has too few SPRs");
  return spr;
}
const SUGGESTED = samplesAt("suggested");
const SUBMITTED = samplesAt("submitted");

function harness() {
  let app: TestApp | undefined;
  const sessions = new Map<Role, Browser>();
  const t = (): TestApp => {
    if (!app) throw new Error("the app has not started");
    return app;
  };
  const as = (role: Role): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  const read = async (role: Role, path: string): Promise<unknown> => {
    const res = await call(t(), as(role), "get", path);
    expect(res.status, `${role} ${path}`).toBe(200);
    return res.body;
  };
  const tasksOf = async (role: Role) =>
    taskListResponseSchema.parse(await read(role, `${W}/tasks?pageSize=200`))
      .data;
  const list = async (): Promise<ReadonlyMap<string, SprRow>> => {
    const { data } = sprListSchema.parse(
      await read("PRODUCT_MANAGER", `${S}?pageSize=200`),
    );
    return new Map(data.map((row) => [row.recordNo, row]));
  };
  const act = async (role: Role, path: string, body: object = {}) => {
    const res = await call(t(), as(role), "post", `${W}/${path}`, {
      csrf: true,
      body,
    });
    expect(res.status, `${role} ${path}: ${res.text}`).toBe(200);
  };

  return {
    t,
    list,
    tasksOf,
    start: async () => {
      app = await createTestApp({ APPROVER_GROUP: "on" });
      for (const role of ROLES) sessions.set(role, await demoSignIn(app, role));
    },
    read,
    raise: async ({ orderNo }: Sample): Promise<string> => {
      const task = (await tasksOf("PRODUCT_MANAGER")).find(
        (one) => one.kind === "RAISE_SPR" && one.orderNo === orderNo,
      );
      if (!task) throw new Error(`no task to raise the SPR of ${orderNo}`);
      await act("PRODUCT_MANAGER", `tasks/${task.id}/complete`);
      return task.id;
    },
    takeBackRaise: (taskId: string) =>
      act("PRODUCT_MANAGER", `tasks/${taskId}/undo`),
    decide: ({ recordNo }: Sample, outcome: "approve" | "reject") =>
      act("APPROVER", `sprs/${recordNo}/${outcome}`, {
        comment: "Checked against the quote.",
      }),
    undoDecision: ({ recordNo }: Sample) =>
      act("APPROVER", `sprs/${recordNo}/undo`),
    /** Marks the vendor PO of an approved SPR as placed, as My tasks does, and answers with the task. */
    place: async ({ orderNo }: Sample): Promise<string> => {
      const task = (await tasksOf("PRODUCT_MANAGER")).find(
        (one) => one.kind === "PLACE_VENDOR_PO" && one.orderNo === orderNo,
      );
      if (!task)
        throw new Error(`no task to place the vendor PO of ${orderNo}`);
      await act("PRODUCT_MANAGER", `tasks/${task.id}/complete`);
      return task.id;
    },
    takeBackPlacing: (taskId: string) =>
      act("PRODUCT_MANAGER", `tasks/${taskId}/undo`),
    /**
     * Checks that the list, the item's page and the SPR's own page say one
     * thing of every sample, and answers what the list says. The SPR's own
     * page has one word, `decided`, for both outcomes and for what was ordered.
     */
    agreed: async (): Promise<ReadonlyMap<string, SprState>> => {
      const rows = await list();
      expect([...rows.keys()].toSorted()).toEqual(
        SAMPLES.map(({ recordNo }) => recordNo).toSorted(),
      );
      for (const { recordNo, itemNo } of SAMPLES) {
        const row = rows.get(recordNo);
        const item = itemResponseSchema.parse(
          await read(
            "PRODUCT_MANAGER",
            `${API_BASE_PATH}/master-data/items/${itemNo}`,
          ),
        ).data;
        // Its own SPRs, each of them, and none of another item.
        expect(
          item.sprs.map((spr) => spr.recordNo).toSorted(),
          `the SPRs of ${itemNo}`,
        ).toEqual(
          [...rows.values()]
            .filter((each) => each.item.no === itemNo)
            .map((each) => each.recordNo)
            .toSorted(),
        );
        const onItem = item.sprs.find((spr) => spr.recordNo === recordNo);
        expect(onItem, `${recordNo} on ${itemNo}`).toMatchObject({
          state: row?.state,
          navisionNo: row?.purchaseOrderNo,
          quantity: row?.quantity,
          needBy: row?.needBy,
          requestedBy: row?.requestedBy,
        });
        const own = sprResponseSchema.parse(
          await read("PRODUCT_MANAGER", `${W}/sprs/${recordNo}`),
        ).data;
        expect(
          own.stage === "decided" ? own.decision?.outcome : own.stage,
          recordNo,
        ).toBe(row?.state === "ordered" ? "approved" : row?.state);
        if (row?.purchaseOrderNo !== null)
          expect(row?.state, recordNo).toBe("ordered");
      }
      return new Map([...rows].map(([no, { state }]) => [no, state]));
    },
  };
}

const raised = pick(SUGGESTED, 0);
const takenBack = pick(SUGGESTED, 1);
const approved = pick(SUBMITTED, 0);
const rejected = pick(SUBMITTED, 1);
const undone = pick(SUBMITTED, 2);
const raisedAgain = pick(SUBMITTED, 3);
const placed = pick(SUBMITTED, 4);
const placedTooSoon = pick(SUBMITTED, 5);

/** The list may never contradict another page (#155, ADR 0135). */
describe("where an SPR stands: one answer in the list, on its item's page and on its own", () => {
  const h = harness();
  beforeAll(async () => {
    await resetTestData();
    await h.start();
  });
  afterAll(async () => {
    await h.t().close();
  });

  it("agrees on all the samples as the database is filled", async () => {
    const states = await h.agreed();
    for (const [status, state] of [
      ["suggested", "suggested"],
      ["submitted", "with-approvers"],
      ["approved", "ordered"],
    ] as const) {
      for (const { recordNo } of samplesAt(status))
        expect(states.get(recordNo), recordNo).toBe(state);
    }
  });

  /** How often a page of the list asks the workflow about the orders. */
  const asked = async (query: string) =>
    (await sqlOf(() => h.read("PRODUCT_MANAGER", `${S}?${query}`))).filter(
      (sql) => /FROM (?:"public"\.)?"WorkflowInstance"/.test(sql),
    );

  it("asks where the orders stand once, however many SPRs it shows", async () => {
    expect(await asked("pageSize=1")).toHaveLength(1);
    expect(await asked("pageSize=200")).toHaveLength(1);
  });

  it("agrees on all of them after a raise, a decision and a placed vendor PO, and after each is taken back", async () => {
    const before = await h.agreed();
    const from = new Date().toISOString();

    await h.raise(raised);
    await h.takeBackRaise(await h.raise(takenBack));
    await h.decide(approved, "approve");
    await h.decide(rejected, "reject");
    await h.decide(undone, "approve");
    await h.undoDecision(undone);
    await h.decide(raisedAgain, "reject");
    await h.raise(raisedAgain);
    await h.decide(placed, "approve");
    await h.place(placed);
    await h.decide(placedTooSoon, "approve");
    await h.takeBackPlacing(await h.place(placedTooSoon));

    const after = await h.agreed();
    // Three were taken back or raised again, and stand where they stood.
    expect(
      new Map([...after].filter(([no, state]) => before.get(no) !== state)),
    ).toEqual(
      new Map([
        [raised.recordNo, "with-approvers"],
        [approved.recordNo, "approved"],
        [rejected.recordNo, "rejected"],
        [placed.recordNo, "ordered"],
        [placedTooSoon.recordNo, "approved"],
      ]),
    );
    // One more question for all the approved ones together, and no more.
    expect(await asked("pageSize=200")).toHaveLength(2);

    const rows = await h.list();
    const held = (spr: Sample) => rows.get(spr.recordNo)?.held;
    // Ordered in OrderPilot, and Business Central has no purchase order for it yet.
    expect(held(placed)).toBeNull();
    expect(rows.get(placed.recordNo)?.purchaseOrderNo).toBeNull();
    for (const [spr, role] of [
      [raised, "APPROVER"],
      [takenBack, "PRODUCT_MANAGER"],
      [approved, "PRODUCT_MANAGER"],
      [rejected, "PRODUCT_MANAGER"],
      [undone, "APPROVER"],
      [raisedAgain, "APPROVER"],
      [placedTooSoon, "PRODUCT_MANAGER"],
    ] as const) {
      expect(held(spr), spr.recordNo).toMatchObject({ by: role });
      expect(
        (held(spr)?.since ?? "") >= from,
        `${spr.recordNo} waits since it moved`,
      ).toBe(true);
    }
    // What waits stays on top, the one that has waited longest first.
    const waits = [...rows.values()].map((row) => row.held !== null);
    expect(waits.lastIndexOf(true)).toBeLessThan(waits.indexOf(false));
  });

  it("gives a new SPR a number that no sample has, today too", async () => {
    const number = await h.t().app.get(RecordNumberService).next("SPR", NOW);
    expect(number).toBe(`SPR-${recordDay(NOW)}-0001`);
    expect(sprSourceOf(number)).toBe("stored");
    const rows = await h.list();
    expect(rows.has(number)).toBe(false);
    expect([...rows.keys()].map(sprSourceOf)).toEqual(
      SAMPLES.map(() => "sample"),
    );
  });
});

/**
 * The samples' numbers changed with this list, and a release does not fill the
 * database again: until the reset in the night its records and tasks carry the
 * numbers that the version before gave them. So does a database on a developer's
 * own computer, also after its next seed, which adds no row that is there.
 */
describe("a database that still has the sample numbers of the release before", () => {
  const h = harness();
  /** That release counted the samples of each day from 1. */
  const numbersBefore = (): readonly (readonly [string, string])[] => {
    const counted = new Map<string, number>();
    return SAMPLES.map(({ recordNo }) => {
      const day = recordNo.slice(0, -4);
      const sequence = (counted.get(day) ?? 0) + 1;
      counted.set(day, sequence);
      return [recordNo, `${day}${String(sequence).padStart(4, "0")}`];
    });
  };

  beforeAll(async () => {
    await resetTestData();
    await h.start();
    const { client } = h.t().app.get(Database);
    for (const [recordNo, old] of numbersBefore()) {
      await client.workflowRecord.update({
        where: { recordNo },
        data: { recordNo: old },
      });
      await client.workflowTask.updateMany({
        where: { recordNo },
        data: { recordNo: old },
      });
    }
    // The seed of that release moved each day's counter past its samples too.
    const day = recordDay(NOW);
    await client.recordCounter.upsert({
      where: { recordType_day: { recordType: "SPR", day } },
      create: { recordType: "SPR", day, lastValue: 5 },
      update: { lastValue: 5 },
    });
  });
  afterAll(async () => {
    await h.t().close();
  });

  it("shows every SPR where it stands, under the new numbers", async () => {
    const { client } = h.t().app.get(Database);
    expect(
      await client.workflowRecord.count({
        where: { recordNo: { in: SAMPLES.map(({ recordNo }) => recordNo) } },
      }),
    ).toBe(0);
    const states = [...(await h.agreed()).values()];
    expect(states.filter((state) => state === "with-approvers")).toHaveLength(
      SUBMITTED.length,
    );
  });

  it("leads from each of the approver's tasks to an SPR that is there", async () => {
    const tasks = (await h.tasksOf("APPROVER")).filter(
      ({ kind }) => kind === "APPROVE_SPR",
    );
    expect(tasks.map(({ ref }) => ref?.recordNo).toSorted()).toEqual(
      SUBMITTED.map(({ recordNo }) => recordNo).toSorted(),
    );
  });

  it("raises, approves and rejects, and the seed run again adds no second record", async () => {
    await h.raise(raised);
    await h.decide(approved, "approve");
    await h.decide(rejected, "reject");
    const { client } = h.t().app.get(Database);
    const records = () =>
      client.workflowRecord.count({ where: { recordType: "SPR" } });
    const before = await records();
    await runSeed(testConfig());
    expect(await records()).toBe(before);

    const states = await h.agreed();
    expect(states.get(raised.recordNo)).toBe("with-approvers");
    expect(states.get(approved.recordNo)).toBe("approved");
    expect(states.get(rejected.recordNo)).toBe("rejected");
  });

  it("still gives a new SPR a number that no sample has", async () => {
    const number = await h.t().app.get(RecordNumberService).next("SPR", NOW);
    expect(number).toBe(`SPR-${recordDay(NOW)}-0006`);
    expect(sprSourceOf(number)).toBe("stored");
  });
});
