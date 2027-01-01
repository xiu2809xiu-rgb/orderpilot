import {
  DEFAULT_TASK_SLAS,
  type InboxRole,
  type Role,
  type TaskKind,
} from "@orderpilot/shared";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import type { Database } from "../../src/database/database.js";
import {
  ApprovalOverdueNotifier,
  type OverdueApproval,
} from "../../src/modules/workflows/domain/approval-overdue-notifier.js";
import { sprSubmittedFact } from "../../src/modules/workflows/domain/spr-handoff.contract.js";
import { SprHandoff } from "../../src/modules/workflows/domain/spr-handoff.js";
import { TaskSweepService } from "../../src/modules/workflows/task-sweep.service.js";
import {
  noticeListResponseSchema,
  taskListResponseSchema,
} from "../../src/modules/workflows/workflows.schemas.js";
import { API, adminByPassword, call } from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import {
  SECOND,
  SprFlowHarness,
  type Step,
  type Who,
} from "../support/spr-flow-harness.js";

const W = `${API}/workflows`;
const HOUR = 3_600_000;

class FakeNotifier extends ApprovalOverdueNotifier {
  readonly sent: OverdueApproval[] = [];

  notify(approval: OverdueApproval): Promise<void> {
    this.sent.push(approval);
    return Promise.resolve();
  }
}

/** Every task an SPR has had, over HTTP on area 4's real policy (#251, point 1). */
describe("the tasks of an SPR's own flow (#251, point 1)", () => {
  const fake = new FakeNotifier();
  let h: SprFlowHarness;
  let database: Database;

  const taken = (who: Who, no: string, step: Step) => h.taken(who, no, step);
  const tasksOf = (no: string) =>
    database.client.workflowTask.findMany({
      where: { instance: { orderRef: no } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        kind: true,
        assigneeRole: true,
        status: true,
        recordNo: true,
        createdAt: true,
        dueAt: true,
        completedAt: true,
      },
    });
  /** The history in one look: "ROUTE_SPR DONE". */
  const historyOf = async (no: string) =>
    (await tasksOf(no)).map((task) => `${task.kind} ${task.status}`);
  /** The one open task: more than one, or none, fails. */
  async function openTask(no: string) {
    const open = (await tasksOf(no)).filter((task) => task.status === "OPEN");
    expect(open.map((task) => task.kind)).toHaveLength(1);
    const [task] = open;
    if (!task) throw new Error(`${no} has no open task`);
    return {
      ...task,
      at: (hours: number) => new Date(task.createdAt.getTime() + hours * HOUR),
    };
  }

  const sweep = (now: Date) => h.t.app.get(TaskSweepService).sweep(now);
  const noticesOf = async (taskId: string) =>
    (
      await database.client.workflowNotification.findMany({
        where: { taskId },
        orderBy: { sentAt: "asc" },
      })
    ).map((notice) => `${notice.kind} ${notice.recipientRole}`);

  async function inboxOf(who: Who, inbox?: InboxRole) {
    const url = inbox ? `${W}/inboxes/${inbox}/tasks` : `${W}/tasks`;
    const res = await call(h.t, h.as(who), "get", `${url}?pageSize=200`);
    expect(res.status).toBe(200);
    return taskListResponseSchema.parse(res.body).data;
  }
  const inInbox = async (who: Who, no: string, inbox?: InboxRole) =>
    (await inboxOf(who, inbox)).filter((task) => task.ref?.recordNo === no);
  async function sentTo(role: Role, no: string) {
    const url = `${W}/reminders/for-me?pageSize=200&source=stored`;
    const res = await call(h.t, h.as(role), "get", url);
    expect(res.status).toBe(200);
    return noticeListResponseSchema
      .parse(res.body)
      .data.filter((notice) => notice.ref?.recordNo === no);
  }

  beforeAll(async () => {
    h = await SprFlowHarness.start("off", (builder) =>
      builder.overrideProvider(ApprovalOverdueNotifier).useValue(fake),
    );
    ({ database } = h);
  }, 60_000);
  beforeEach(() => {
    fake.sent.length = 0;
  });
  afterAll(async () => {
    await h.t.close();
    await resetTestData();
  });

  describe("which one is open", () => {
    it("is one at each step, for the team that holds the SPR, and due by that kind's setting", async () => {
      const no = await h.submitted({ submittedAt: new Date() });
      const walk: readonly (readonly [
        Who | null,
        Step | null,
        TaskKind,
        Role,
      ])[] = [
        [null, null, "ROUTE_SPR", "SUPPORT"],
        ["SUPPORT", "route", "APPROVE_SPR", "APPROVER"],
        ["APPROVER", "approve", "HAND_BACK_SPR", "SUPPORT"],
        ["SUPPORT", "hand-back", "PLACE_VENDOR_PO", "PRODUCT_MANAGER"],
      ];
      for (const [who, step, kind, role] of walk) {
        if (who && step) await taken(who, no, step);
        const task = await openTask(no);
        expect(task, kind).toMatchObject({
          kind,
          assigneeRole: role,
          recordNo: no,
          completedAt: null,
        });
        const sla = DEFAULT_TASK_SLAS.find((each) => each.taskKind === kind);
        expect(task.dueAt, kind).toEqual(
          task.at((sla?.dueAfterMinutes ?? 0) / 60),
        );
      }

      const done = (await tasksOf(no)).slice(0, -1);
      expect(done.map((task) => [task.kind, task.status])).toEqual([
        ["ROUTE_SPR", "DONE"],
        ["APPROVE_SPR", "DONE"],
        ["HAND_BACK_SPR", "DONE"],
      ]);
      for (const task of done) expect(task.completedAt).not.toBeNull();
    });

    it("starts from when the SPR was submitted, not from when the port was told", async () => {
      const no = await h.submitted();
      expect((await openTask(no)).createdAt).toEqual(
        new Date("2027-01-04T02:00:00.000Z"),
      );
    });

    it("goes back to the product manager after a rejection, and each round has tasks of its own", async () => {
      const no = await h.decided("reject");
      expect(await openTask(no)).toMatchObject({
        kind: "RAISE_SPR",
        assigneeRole: "PRODUCT_MANAGER",
      });

      const submittedAt = new Date();
      await h.submitted({ recordNo: no, submissionNo: 2, submittedAt });
      await taken("SUPPORT", no, "route");

      expect((await historyOf(no)).sort()).toEqual(
        [
          "ROUTE_SPR DONE",
          "APPROVE_SPR DONE",
          "RAISE_SPR DONE",
          "ROUTE_SPR DONE",
          "APPROVE_SPR OPEN",
        ].sort(),
      );
    });

    it.each([
      ["with the coordinator", "ROUTE_SPR", () => h.submitted()],
      ["with the approvers", "APPROVE_SPR", () => h.routed()],
      ["rejected", "RAISE_SPR", () => h.decided("reject")],
    ])("is cancelled by a withdrawal %s", async (_, kind, at) => {
      const no = await at();
      const task = await openTask(no);

      await taken("PRODUCT_MANAGER", no, "withdraw");

      const after = await tasksOf(no);
      expect(after.filter((each) => each.status === "OPEN")).toEqual([]);
      expect(after.find((each) => each.id === task.id)).toMatchObject({
        kind,
        status: "CANCELLED",
      });
    });

    it.each([
      ["approve", "HAND_BACK_SPR"],
      ["reject", "RAISE_SPR"],
    ] as const)(
      "gives an undone %s back to the approvers on its first clock, and cancels what it had opened",
      async (step, opened) => {
        const no = await h.routed();
        const first = await openTask(no);
        await taken("APPROVER", no, step);
        expect((await openTask(no)).kind).toBe(opened);

        await taken("APPROVER", no, "undo");

        const again = await openTask(no);
        expect(again).toMatchObject({
          id: first.id,
          kind: "APPROVE_SPR",
          createdAt: first.createdAt,
          dueAt: first.dueAt,
          completedAt: null,
        });
        expect(await historyOf(no)).toContain(`${opened} CANCELLED`);
      },
    );

    it("gives back only the last round's approval when a second round is undone", async () => {
      const no = await h.decided("reject");
      await h.submitted({
        recordNo: no,
        submissionNo: 2,
        submittedAt: new Date(),
      });
      await taken("SUPPORT", no, "route");
      const second = await openTask(no);
      await taken("APPROVER", no, "approve");

      await taken("APPROVER", no, "undo");

      expect((await openTask(no)).id).toBe(second.id);
    });

    it("is untouched by a refused move, and by one whose audit row fails", async () => {
      const no = await h.routed();
      const before = await tasksOf(no);

      expect((await h.send("SUPPORT", no, "hand-back")).status).toBe(409);
      const spy = vi
        .spyOn(h.t.app.get(AuditService), "record")
        .mockRejectedValueOnce(new Error("audit is down"));
      try {
        expect((await h.send("APPROVER", no, "approve")).status).toBe(500);
      } finally {
        spy.mockRestore();
      }

      expect(await tasksOf(no)).toEqual(before);
    });

    it("is not there when the form's own write fails after the port", async () => {
      const no = "SPR-20270104-7777";
      const raiser = {
        ...h.personOf("PRODUCT_MANAGER"),
        role: "PRODUCT_MANAGER",
      } as const;
      await expect(
        database.transaction(async () => {
          await h.t.app
            .get(SprHandoff, { strict: false })
            .submitted(sprSubmittedFact(no, raiser));
          throw new Error("the form could not be saved");
        }),
      ).rejects.toThrow("the form could not be saved");
      expect(await tasksOf(no)).toEqual([]);
    });
  });

  describe("in the inbox", () => {
    it("names the SPR and what it would buy, and no order, in the holder's inbox alone", async () => {
      const no = await h.routed();
      const task = await openTask(no);

      const [row, ...more] = await inInbox("APPROVER", no);

      expect(more).toEqual([]);
      expect(row).toMatchObject({
        id: task.id,
        kind: "APPROVE_SPR",
        assigneeRole: "APPROVER",
        orderNo: null,
        ref: { recordNo: no, navisionNo: null },
        status: "OPEN",
        overdue: false,
        currencyCode: "USD",
        amount: { masked: false, value: "91.91" },
        spr: {
          itemNo: "I-0008",
          itemDescription: "Synthetic power bank",
          quantity: "7",
          monthsOfCover: "0.5",
        },
      });
      expect(row).not.toHaveProperty("customerNo");
      expect(await inInbox("SUPPORT", no)).toEqual([]);
      expect(await inInbox("PRODUCT_MANAGER", no)).toEqual([]);
    });

    it("hides what it costs from Support, who sends it on", async () => {
      const no = await h.submitted();

      const [row] = await inInbox("SUPPORT", no);

      expect(row?.kind).toBe("ROUTE_SPR");
      expect(row?.amount).toMatchObject({
        field: "item.unitCost",
        masked: true,
        value: null,
      });
      expect(JSON.stringify(row)).not.toMatch(/13\.13|91\.91/);
    });

    it("leaves with the step it was for", async () => {
      const no = await h.submitted();
      expect(await inInbox("SUPPORT", no)).toHaveLength(1);
      await taken("SUPPORT", no, "route");
      expect(await inInbox("SUPPORT", no)).toEqual([]);
    });
  });

  describe("by its id", () => {
    const act = (who: Who, taskId: string, what: "complete" | "undo") =>
      call(h.t, h.as(who), "post", `${W}/tasks/${taskId}/${what}`, {
        csrf: true,
      });

    it.each([
      ["RAISE_SPR", "PRODUCT_MANAGER", () => h.decided("reject")],
      [
        "PLACE_VENDOR_PO",
        "PRODUCT_MANAGER",
        async () => {
          const no = await h.decided("approve");
          await taken("SUPPORT", no, "hand-back");
          return no;
        },
      ],
      ["ROUTE_SPR", "SUPPORT", () => h.submitted()],
    ] as const)(
      "%s cannot be marked as done, which would leave the SPR where it is",
      async (kind, who, at) => {
        const no = await at();
        const task = await openTask(no);
        expect(task.kind).toBe(kind);
        const before = [await h.read(no), await tasksOf(no)];

        const res = await act(who, task.id, "complete");

        expect(res.status).toBe(409);
        expect(JSON.stringify(res.body)).toMatch(/finished on its own screen/);
        expect([await h.read(no), await tasksOf(no)]).toEqual(before);
      },
    );

    it("cannot be opened again once it is done, nor touched from another inbox", async () => {
      const no = await h.decided("reject");
      const raise = await openTask(no);
      expect((await act("SUPPORT", raise.id, "complete")).status).toBe(403);
      await h.submitted({
        recordNo: no,
        submissionNo: 2,
        submittedAt: new Date(),
      });
      const before = await tasksOf(no);

      expect((await act("PRODUCT_MANAGER", raise.id, "undo")).status).toBe(409);

      expect(await tasksOf(no)).toEqual(before);
    });
  });

  describe("on the clock", () => {
    it("reminds the coordinator before it is due, then tells the approvers, once each however often it runs", async () => {
      const no = await h.submitted({ submittedAt: new Date() });
      const task = await openTask(no);

      await sweep(task.at(5.9));
      expect(await noticesOf(task.id)).toEqual([]);
      await Promise.all([sweep(task.at(6)), sweep(task.at(6))]);
      await sweep(task.at(7));
      expect(await noticesOf(task.id)).toEqual(["REMINDER SUPPORT"]);

      await sweep(task.at(16));
      await sweep(task.at(17));
      expect(await noticesOf(task.id)).toEqual([
        "REMINDER SUPPORT",
        "ESCALATION APPROVER",
      ]);
    });

    it("shows what went out under the SPR's own number, and names no order", async () => {
      const no = await h.submitted({ submittedAt: new Date() });
      const task = await openTask(no);
      await sweep(task.at(6));

      const [notice, ...more] = await sentTo("SUPPORT", no);

      expect(more).toEqual([]);
      expect(notice).toMatchObject({
        kind: "REMINDER",
        taskKind: "ROUTE_SPR",
        orderNo: null,
        ref: { recordNo: no, navisionNo: null },
      });
      await taken("SUPPORT", no, "route");
      expect(await sentTo("SUPPORT", no), "gone with the task").toEqual([]);
    });

    it("sends nothing on a step that is over", async () => {
      const no = await h.submitted({ submittedAt: new Date() });
      const task = await openTask(no);
      await taken("SUPPORT", no, "route");
      await sweep(task.at(48));
      expect(await noticesOf(task.id)).toEqual([]);
    });

    it("reminds and escalates a second round as it did the first", async () => {
      // By the SPR and not by the task: a row used again would show the first round's.
      const sent = async (no: string) =>
        (
          await database.client.workflowNotification.findMany({
            where: { orderRef: no },
          })
        )
          .map((notice) => `${notice.kind} ${notice.recipientRole}`)
          .sort();
      const no = await h.routed({ submittedAt: new Date() });
      await sweep((await openTask(no)).at(24));
      const once = ["ESCALATION MANAGEMENT", "REMINDER APPROVER"];
      expect(await sent(no)).toEqual(once);

      await taken("APPROVER", no, "reject");
      const submittedAt = new Date();
      await h.submitted({ recordNo: no, submissionNo: 2, submittedAt });
      await taken("SUPPORT", no, "route");
      await sweep((await openTask(no)).at(24));

      expect(await sent(no)).toEqual([...once, ...once].sort());
    });

    it("moves the due date of an open task with its setting", async () => {
      const no = await h.submitted();
      const task = await openTask(no);
      const seeded = DEFAULT_TASK_SLAS.find((s) => s.taskKind === "ROUTE_SPR");
      if (!seeded) throw new Error("ROUTE_SPR has no default");
      const { taskKind, ...times } = seeded;
      const admin = await adminByPassword(h.t);
      const put = (body: object) =>
        call(h.t, admin, "put", `${W}/sla-settings/${taskKind}`, {
          csrf: true,
          body,
        });

      const res = await put({ ...times, dueAfterMinutes: 240 });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      try {
        expect((await openTask(no)).dueAt).toEqual(task.at(4));
      } finally {
        expect((await put(times)).status).toBe(200);
      }
    });
  });

  describe("Spectra's 24-hour rule: the approver group is emailed through the port", () => {
    const sentAbout = (no: string) =>
      fake.sent.filter((approval) => approval.recordNo === no);

    it("hands it the SPR, no order, and everyone who may decide it, once", async () => {
      const no = await h.routed();
      const task = await openTask(no);

      await sweep(task.at(23.9));
      expect(sentAbout(no)).toEqual([]);
      await sweep(task.at(24));
      await sweep(task.at(48));

      const [approval, ...more] = sentAbout(no);
      expect(more).toEqual([]);
      expect(approval).toMatchObject({
        key: `task:${task.id}:escalation`,
        taskId: task.id,
        orderRef: null,
        recordNo: no,
        dueAt: task.dueAt.toISOString(),
      });
      expect(approval?.approvers.map((each) => each.userId).sort()).toEqual(
        [
          h.personOf("APPROVER").userId,
          h.personOf("OTHER_APPROVER").userId,
        ].sort(),
      );
      expect(JSON.stringify(approval)).not.toMatch(/13\.13|91\.91|@/);
    });

    it("leaves out whoever routed it, whom the policy would refuse", async () => {
      await h.holding("APPROVER", "spr.route", async () => {
        const no = await h.submitted();
        await taken("APPROVER", no, "route");
        await sweep((await openTask(no)).at(24));

        expect(sentAbout(no).map((each) => each.approvers)).toEqual([
          [
            {
              userId: h.personOf("OTHER_APPROVER").userId,
              displayName: SECOND.OTHER_APPROVER.name,
            },
          ],
        ]);
      });
    });

    it("emails nobody when the only approver left routed it, says why, and still tells Management", async () => {
      await h.holding("APPROVER", "spr.route", async () => {
        const no = await h.submitted({
          submittedBy: {
            ...h.personOf("OTHER_APPROVER"),
            role: "PRODUCT_MANAGER",
          },
        });
        await taken("APPROVER", no, "route");
        const task = await openTask(no);

        await sweep(task.at(24));

        expect(sentAbout(no)).toEqual([]);
        expect(await noticesOf(task.id)).toContain("ESCALATION MANAGEMENT");
        const said = h.t
          .logLines()
          .find((line) => line.taskId === task.id && line.reason);
        expect(said?.reason).toMatch(/routed it/);
      });
    });
  });
});
