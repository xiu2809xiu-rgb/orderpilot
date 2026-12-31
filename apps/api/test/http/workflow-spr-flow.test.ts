import {
  IDEMPOTENCY_KEY_HEADER,
  ROLES,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { demoEmail } from "../../src/auth/demo-accounts.js";
import { AuditService } from "../../src/audit/audit.service.js";
import { PasswordHasher } from "../../src/auth/domain/password-hasher.js";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { Database } from "../../src/database/database.js";
import { ApprovalSetupRepository } from "../../src/modules/governance/approval-setup.repository.js";
import { SALES_FLOW_KEY } from "../../src/modules/workflows/domain/sales-flow.js";
import { sprSubmittedFact } from "../../src/modules/workflows/domain/spr-handoff.contract.js";
import {
  SprHandoff,
  type SprSubmitted,
} from "../../src/modules/workflows/domain/spr-handoff.js";
import { StockSprRepository } from "../../src/modules/workflows/stock-spr.repository.js";
import {
  sprDecisionResponseSchema,
  sprDecisionUndoResponseSchema,
  sprMoveResponseSchema,
} from "../../src/modules/workflows/workflows.schemas.js";
import { UserRepository } from "../../src/users/user.repository.js";
import {
  API,
  call,
  demoSignIn,
  passwordSignIn,
  type Browser,
} from "../support/auth.js";
import { TEST_DEMO_PASSWORD } from "../support/infrastructure.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const W = `${API}/workflows`;
/** A second person in a role, so that "only this one" can be told from "only this role". */
const SECOND = {
  OTHER_APPROVER: { name: "Second Approver", role: "APPROVER" },
  OTHER_PM: { name: "Second Product Manager", role: "PRODUCT_MANAGER" },
} as const;
type Who = Role | keyof typeof SECOND;
type Step = "route" | "approve" | "reject" | "undo" | "hand-back" | "withdraw";

const BODIES: Partial<Record<Step, object>> = {
  approve: { comment: "Checked against the quote." },
  reject: { comment: "Cover is enough." },
  withdraw: { reason: "The customer called it off." },
};

/**
 * An SPR raised from stock, moved over HTTP on area 4's real policy (#251,
 * point 1). It gets in through the port, as it will from the SPR form (P-60).
 */
describe("an SPR's own flow (#251, point 1)", () => {
  let t: TestApp;
  let database: Database;
  let sprs: StockSprRepository;
  let sessions = new Map<Who, Browser>();
  let serial = 0;

  async function start(limits: "on" | "off"): Promise<void> {
    await resetTestData();
    t = await createTestApp({ APPROVER_GROUP: "on", APPROVAL_LIMITS: limits });
    database = t.app.get(Database);
    sprs = t.app.get(StockSprRepository);
    const users = t.app.get(UserRepository);
    sessions = new Map();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
    for (const who of ["OTHER_APPROVER", "OTHER_PM"] as const) {
      const email = `${who.toLowerCase().replace("_", ".")}@example.test`;
      await users.create({
        email,
        displayName: SECOND[who].name,
        role: SECOND[who].role,
        passwordHash: await t.app.get(PasswordHasher).hash(TEST_DEMO_PASSWORD),
      });
      sessions.set(who, await passwordSignIn(t, email));
    }
  }

  const as = (who: Who): Browser => {
    const browser = sessions.get(who);
    if (!browser) throw new Error(`No session for ${who}`);
    return browser;
  };
  const personOf = (who: Who) => {
    const { id, displayName } = as(who).session.user;
    return { userId: id, name: displayName };
  };
  const send = (
    who: Who | null,
    recordNo: string,
    step: Step,
    { body = BODIES[step], key }: { body?: object; key?: string } = {},
  ) =>
    call(t, who && as(who), "post", `${W}/sprs/${recordNo}/${step}`, {
      csrf: true,
      ...(body ? { body } : {}),
    }).set(key ? { [IDEMPOTENCY_KEY_HEADER]: key } : {});
  /** The same, for a step that has to work before the one under test. */
  async function taken(who: Who, recordNo: string, step: Step) {
    const res = await send(who, recordNo, step);
    expect(res.status, `${who} ${step}: ${JSON.stringify(res.body)}`).toBe(200);
    return res;
  }

  /** Submits an SPR, new unless it is given a number, and answers its number. */
  async function submitted(
    changes: Partial<SprSubmitted> = {},
  ): Promise<string> {
    serial += 1;
    const no = changes.recordNo ?? `SPR-20270104-${String(8000 + serial)}`;
    const raiser = { ...personOf("PRODUCT_MANAGER"), role: "PRODUCT_MANAGER" };
    const fact = sprSubmittedFact(
      no,
      raiser as SprSubmitted["submittedBy"],
      changes,
    );
    await database.transaction(() =>
      t.app.get(SprHandoff, { strict: false }).submitted(fact),
    );
    return no;
  }
  async function routed(changes: Partial<SprSubmitted> = {}): Promise<string> {
    const no = await submitted(changes);
    await taken("SUPPORT", no, "route");
    return no;
  }
  async function decided(step: "approve" | "reject"): Promise<string> {
    const no = await routed();
    await taken("APPROVER", no, step);
    return no;
  }

  async function read(no: string) {
    const stored = await sprs.find(no);
    if (!stored) throw new Error(`${no} is not stored`);
    return stored;
  }
  const statusOf = async (no: string) => (await read(no)).state.status;
  const auditOf = (no: string, action?: string) =>
    database.client.auditEvent.findMany({
      where: { entityType: "Spr", entityId: no, ...(action ? { action } : {}) },
      orderBy: { sequence: "asc" },
      select: {
        action: true,
        actorUserId: true,
        actorRole: true,
        summary: true,
        changes: true,
        traceId: true,
      },
    });
  const refusalsOf = (no: string) => auditOf(no, "workflows.spr.refused");
  const eventsOf = (no: string) =>
    database.client.workflowEvent.findMany({
      where: { instance: { orderRef: no } },
      orderBy: { occurredAt: "asc" },
      select: { type: true, data: true, actorUserId: true, summary: true },
    });
  const messageOf = (res: { body: unknown }) =>
    (res.body as { error: { message: string } }).error.message;

  /** One refusal: its status, its words, one audit row with its rule, and nothing moved. */
  async function expectRefused(
    who: Who,
    no: string,
    step: Step,
    refusal: { status: 403 | 409; rule: string; says: RegExp },
  ): Promise<void> {
    const before = await read(no);
    const rows = (await refusalsOf(no)).length;

    const res = await send(who, no, step);

    expect(res.status).toBe(refusal.status);
    expect(messageOf(res)).toMatch(refusal.says);
    const after = await refusalsOf(no);
    expect(after.length, "one audit row for the refusal").toBe(rows + 1);
    expect(after.at(-1)).toMatchObject({
      actorUserId: personOf(who).userId,
      changes: { rule: refusal.rule, from: before.state.status },
    });
    expect(await read(no)).toEqual(before);
  }

  afterAll(async () => {
    await resetTestData();
  });

  describe("with approval limits off, as Spectra described it", () => {
    beforeAll(async () => {
      await start("off");
    }, 60_000);
    afterAll(async () => {
      await t.close();
    });

    it("goes from the coordinator to the approvers and back to the product manager, and moves no order", async () => {
      const orders = () =>
        database.client.workflowInstance.findMany({
          where: { definition: { key: SALES_FLOW_KEY } },
          orderBy: { id: "asc" },
          select: { id: true, status: true, version: true },
        });
      const before = await orders();
      expect(before.length).toBeGreaterThan(0);
      const no = await submitted();

      const sent = await taken("SUPPORT", no, "route");
      expect(sprMoveResponseSchema.parse(sent.body).data).toEqual({
        applied: true,
        message: "Sent to the approvers.",
        recordNo: no,
        stage: "with-approvers",
      });
      const support = personOf("SUPPORT");
      expect((await read(no)).spr.routed).toMatchObject({
        byUserId: support.userId,
        by: support.name,
      });

      const approved = await taken("APPROVER", no, "approve");
      expect(sprDecisionResponseSchema.parse(approved.body).data).toEqual({
        applied: true,
        message: "Recorded. The SPR has moved on.",
        recordNo: no,
        outcome: "approved",
        comment: "Checked against the quote.",
      });
      expect((await read(no)).spr.decision).toMatchObject({
        outcome: "approved",
        byUserId: personOf("APPROVER").userId,
        comment: "Checked against the quote.",
      });

      const back = await taken("SUPPORT", no, "hand-back");
      expect(sprMoveResponseSchema.parse(back.body).data).toMatchObject({
        message: "Handed back to the product manager.",
        stage: "handed-back",
      });
      expect(await statusOf(no)).toBe("HandedBack");

      const events = await eventsOf(no);
      expect(events.map((event) => event.type).sort()).toEqual(
        ["APPROVED", "HANDED_BACK", "ROUTED", "SUBMITTED"].sort(),
      );
      const rows = await auditOf(no);
      expect(rows.map((row) => [row.action, row.changes])).toEqual([
        ["workflows.spr.submitted", expect.anything()],
        [
          "workflows.spr.routed",
          { from: "WithCoordinator", to: "WithApprovers" },
        ],
        ["workflows.spr.approved", expect.anything()],
        ["workflows.spr.handed-back", { from: "Approved", to: "HandedBack" }],
      ]);
      expect(rows[1]).toMatchObject({
        actorUserId: support.userId,
        actorRole: "SUPPORT",
        summary: `${support.name} sent ${no} to the approvers`,
      });
      expect(new Set(rows.map((row) => row.traceId)).size).toBe(rows.length);
      // More roles read a trail than may see a cost.
      expect(JSON.stringify([rows, events])).not.toMatch(/13\.13|91\.91/);
      expect(await orders()).toEqual(before);
    });

    it("keeps with a decision the group it was judged against", async () => {
      const no = await decided("approve");

      const [row] = await auditOf(no, "workflows.spr.approved");

      expect(row?.changes).toMatchObject({
        from: "WithApprovers",
        to: "Approved",
        outcome: "approved",
        comment: "Checked against the quote.",
        group: { limitsOn: false },
      });
      const { group } = row?.changes as { group: { approverIds: string[] } };
      expect([...group.approverIds].sort()).toEqual(
        [personOf("APPROVER").userId, personOf("OTHER_APPROVER").userId].sort(),
      );
    });

    it("starts again with the coordinator once a rejected SPR is corrected", async () => {
      const no = await decided("reject");
      expect((await read(no)).spr.decision).toMatchObject({
        outcome: "rejected",
        comment: "Cover is enough.",
      });
      const rejected = (await eventsOf(no)).find((e) => e.type === "REJECTED");
      expect(rejected?.data).toEqual({ reason: "Cover is enough." });

      await submitted({ recordNo: no, submissionNo: 2, quantity: "5" });
      expect(await statusOf(no)).toBe("WithCoordinator");
      await expectRefused("APPROVER", no, "approve", {
        status: 409,
        rule: "out-of-turn",
        says: /not with the approvers/,
      });
      await taken("SUPPORT", no, "route");
      // Either approver may take the new round, whoever rejected the first.
      await taken("OTHER_APPROVER", no, "approve");

      expect((await read(no)).spr).toMatchObject({
        submissionNo: 2,
        decision: { outcome: "approved", by: SECOND.OTHER_APPROVER.name },
      });
    });

    it.each([
      ["with the coordinator", () => submitted()],
      ["with the approvers", () => routed()],
      ["rejected", () => decided("reject")],
    ])("lets whoever raised it withdraw it while it is %s", async (_, at) => {
      const no = await at();

      const res = await taken("PRODUCT_MANAGER", no, "withdraw");

      expect(sprMoveResponseSchema.parse(res.body).data).toEqual({
        applied: true,
        message: "Withdrawn.",
        recordNo: no,
        stage: "withdrawn",
      });
      const [row] = await auditOf(no, "workflows.spr.withdrawn");
      expect(row?.changes).toMatchObject({
        to: "Withdrawn",
        reason: "The customer called it off.",
      });
      const instance = await database.client.workflowInstance.findFirstOrThrow({
        where: { orderRef: no },
      });
      expect(instance.completedAt).not.toBeNull();
      // Final: nobody can take it any further.
      for (const [who, step] of [
        ["SUPPORT", "route"],
        ["APPROVER", "approve"],
        ["PRODUCT_MANAGER", "withdraw"],
      ] as const) {
        expect((await send(who, no, step)).status, step).toBe(409);
      }
    });

    it("keeps a withdrawal for the person who raised it, and ends it at the approval", async () => {
      const no = await routed();
      const theirs = {
        status: 403,
        rule: "not-the-raiser",
        says: /product manager who raised this SPR/,
      } as const;
      await expectRefused("OTHER_PM", no, "withdraw", theirs);
      // Support may finish tasks, which is the route's permission, and still not this.
      await expectRefused("SUPPORT", no, "withdraw", theirs);
      // Another role is not even told that a number does not exist.
      const unknown = await send("WAREHOUSE", "SPR-20270104-9998", "withdraw");
      expect(unknown.status).toBe(403);
      expect(await refusalsOf("SPR-20270104-9998")).toHaveLength(1);

      await taken("APPROVER", no, "approve");
      await expectRefused("PRODUCT_MANAGER", no, "withdraw", {
        status: 409,
        rule: "out-of-turn",
        says: /can no longer be withdrawn/,
      });
    });

    it("lets only the person who decided undo it, until it is handed back", async () => {
      const no = await decided("approve");
      await expectRefused("OTHER_APPROVER", no, "undo", {
        status: 403,
        rule: "not-the-decider",
        says: /Only the person who decided/,
      });

      const undone = await taken("APPROVER", no, "undo");

      expect(sprDecisionUndoResponseSchema.parse(undone.body).data).toEqual({
        applied: true,
        message: "Undone. The request is waiting for a decision again.",
        recordNo: no,
      });
      const waiting = await read(no);
      expect(waiting.state.status).toBe("WithApprovers");
      expect(waiting.spr.decision).toBeNull();
      expect(waiting.spr.routed, "still routed").not.toBeNull();
      const [row] = await auditOf(no, "workflows.spr.decision-undone");
      expect(row?.changes).toMatchObject({ undone: { outcome: "approved" } });
      const nothing = {
        status: 409,
        rule: "out-of-turn",
        says: /no decision that can still be undone/,
      } as const;
      await expectRefused("APPROVER", no, "undo", nothing);

      await taken("OTHER_APPROVER", no, "approve");
      await taken("SUPPORT", no, "hand-back");
      await expectRefused("OTHER_APPROVER", no, "undo", nothing);
    });

    it("closes with the first decision, and refuses the second", async () => {
      const no = await decided("approve");
      await expectRefused("OTHER_APPROVER", no, "reject", {
        status: 409,
        rule: "already-decided",
        says: /already has a decision/,
      });
    });

    it("keeps one decision when two approvers decide at the same moment", async () => {
      const no = await routed();

      const answers = await Promise.all([
        send("APPROVER", no, "approve"),
        send("OTHER_APPROVER", no, "reject"),
      ]);

      expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
      const kept = [
        ...(await auditOf(no, "workflows.spr.approved")),
        ...(await auditOf(no, "workflows.spr.rejected")),
      ];
      expect(kept).toHaveLength(1);
      expect(await refusalsOf(no)).toHaveLength(1);
      expect((await read(no)).state.decidedByUserId).toBe(kept[0]?.actorUserId);
    });

    it("refuses a move that somebody else's came before, with nothing of it kept", async () => {
      const no = await submitted();
      const real = sprs.save.bind(sprs);
      const spy = vi.spyOn(sprs, "save").mockImplementationOnce(
        // Read a moment before somebody else's move: the version it names is old.
        (stored, move, spr) =>
          real({ ...stored, version: stored.version - 1 }, move, spr),
      );
      try {
        await expectRefused("SUPPORT", no, "route", {
          status: 409,
          rule: "moved-first",
          says: /Someone else moved this SPR first/,
        });
        expect(spy).toHaveBeenCalledOnce();
      } finally {
        spy.mockRestore();
      }
      expect(await auditOf(no, "workflows.spr.routed")).toEqual([]);
    });

    it("stores nothing of a move whose audit row cannot be written", async () => {
      const no = await routed();
      const before = await read(no);
      const key = `audit-down-${no}`;
      const spy = vi
        .spyOn(t.app.get(AuditService), "record")
        .mockRejectedValueOnce(new Error("audit is down"));
      try {
        expect((await send("APPROVER", no, "approve", { key })).status).toBe(
          500,
        );
      } finally {
        spy.mockRestore();
      }
      expect(await read(no)).toEqual(before);
      expect(await eventsOf(no)).toHaveLength(2);
      // The key kept no answer, so the retry decides it.
      expect((await send("APPROVER", no, "approve", { key })).status).toBe(200);
      expect(await statusOf(no)).toBe("Approved");
    });

    it("still refuses when the refusal's own audit row cannot be written", async () => {
      const no = await routed();
      const spy = vi
        .spyOn(t.app.get(AuditService), "record")
        .mockRejectedValueOnce(new Error("audit is down"));
      try {
        const res = await send("SUPPORT", no, "route");
        expect(res.status).toBe(409);
        expect(messageOf(res)).toMatch(/not waiting for the coordinator/);
      } finally {
        spy.mockRestore();
      }
    });

    it("refuses a step out of turn: routed twice, or handed back before an approval", async () => {
      const no = await routed();
      await expectRefused("SUPPORT", no, "route", {
        status: 409,
        rule: "out-of-turn",
        says: /not waiting for the coordinator/,
      });
      await expectRefused("SUPPORT", no, "hand-back", {
        status: 409,
        rule: "out-of-turn",
        says: /Only an approved SPR/,
      });
      await taken("APPROVER", no, "reject");
      await expectRefused("SUPPORT", no, "hand-back", {
        status: 409,
        rule: "out-of-turn",
        says: /Only an approved SPR/,
      });
    });

    /** Area 4's own row for a refusal of its policy, and nothing moved. */
    async function expectPolicyRefuses(who: Who, no: string, rule: string) {
      const before = await read(no);
      expect((await send(who, no, "approve")).status).toBe(403);
      const rows = await auditOf(no, "governance.policy.refused");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actorUserId: personOf(who).userId,
        changes: { rule },
      });
      expect(await read(no)).toEqual(before);
    }

    it("never lets whoever raised it decide it, whatever their role is now", async () => {
      const no = await routed({
        submittedBy: {
          ...personOf("OTHER_APPROVER"),
          role: "PRODUCT_MANAGER",
        },
      });

      await expectPolicyRefuses("OTHER_APPROVER", no, "no-self-approval");

      await taken("APPROVER", no, "approve");
      const [row] = await auditOf(no, "workflows.spr.approved");
      expect(row?.changes).toMatchObject({
        group: { approverIds: [personOf("APPROVER").userId] },
      });
    });

    /** Gives a role a permission for the length of one check. */
    async function holding(
      role: Role,
      permission: Permission,
      check: () => Promise<void>,
    ): Promise<void> {
      const matrix = t.app.get(RolePermissionRepository, { strict: false });
      await matrix.grant(role, permission);
      try {
        await check();
      } finally {
        await matrix.revoke(role, permission);
      }
    }

    it("never lets whoever routed it decide it, and leaves them out of its group", async () => {
      await holding("APPROVER", "spr.route", async () => {
        const no = await submitted();
        await taken("APPROVER", no, "route");

        await expectPolicyRefuses("APPROVER", no, "segregation-of-duties");

        await taken("OTHER_APPROVER", no, "approve");
        const [row] = await auditOf(no, "workflows.spr.approved");
        expect(row?.changes).toMatchObject({
          group: { approverIds: [personOf("OTHER_APPROVER").userId] },
        });
      });
    });

    it("lets whoever raised it route it, when their role may: routing decides nothing", async () => {
      await holding("PRODUCT_MANAGER", "spr.route", async () => {
        const no = await submitted();
        await taken("PRODUCT_MANAGER", no, "route");
        expect(await statusOf(no)).toBe("WithApprovers");
      });
    });

    it("answers a decision sent twice with one key as it did the first time, and decides once", async () => {
      const no = await routed();
      const options = { key: `flow-${no}` };

      const first = await send("APPROVER", no, "approve", options);
      const again = await send("APPROVER", no, "approve", options);

      expect([first.status, again.status]).toEqual([200, 200]);
      expect(again.body).toEqual(first.body);
      expect(await auditOf(no, "workflows.spr.approved")).toHaveLength(1);
      expect(await refusalsOf(no)).toEqual([]);
    });

    describe.each([
      ["route", "PRODUCT_MANAGER", "SUPPORT"],
      ["hand-back", "APPROVER", "SUPPORT"],
      ["withdraw", "AUDITOR", "PRODUCT_MANAGER"],
    ] as const)("the %s route", (step, withoutPermission, allowed) => {
      it("needs a sign-in, and the permission, whose refusal is audited", async () => {
        const no = await submitted();
        expect((await send(null, no, step)).status).toBe(401);

        const before = await database.client.auditEvent.count({
          where: { action: "auth.permission.refused" },
        });
        expect((await send(withoutPermission, no, step)).status).toBe(403);
        expect(
          await database.client.auditEvent.count({
            where: { action: "auth.permission.refused" },
          }),
        ).toBe(before + 1);
        expect(await statusOf(no)).toBe("WithCoordinator");
      });

      it("knows no number that nobody submitted, nor a sample's", async () => {
        const sample = syntheticDataset().sprs[0];
        if (!sample) throw new Error("The dataset has no SPRs");
        for (const no of ["SPR-20270104-9999", sample.recordNo]) {
          expect((await send(allowed, no, step)).status, no).toBe(404);
        }
        expect((await send(allowed, "not-a-number", step)).status).toBe(400);
      });
    });

    it.each([[{}], [{ reason: "   " }], [{ reason: "x".repeat(501) }]])(
      "asks why a withdrawal is made: %j is refused",
      async (body) => {
        const no = await submitted();
        const res = await send("PRODUCT_MANAGER", no, "withdraw", { body });
        expect(res.status).toBe(400);
        expect(await statusOf(no)).toBe("WithCoordinator");
      },
    );
  });

  describe("with approval limits on", () => {
    beforeAll(async () => {
      await start("on");
      const setups = t.app.get(ApprovalSetupRepository, { strict: false });
      const mine = await setups.find(personOf("APPROVER").userId);
      if (!mine) throw new Error(`${demoEmail("APPROVER")} has no setup`);
      const here = {
        ...mine,
        substituteUserId: null,
        awayFrom: null,
        awayUntil: null,
      };
      // The SPR of the contract is 7 of 13.13, so 91.91.
      await setups.save({
        ...here,
        purchaseAmountApprovalLimit: "91.90",
        unlimitedPurchaseApproval: false,
      });
      await setups.save({
        ...here,
        userId: personOf("OTHER_APPROVER").userId,
        approverId: null,
        purchaseAmountApprovalLimit: "91.91",
        unlimitedPurchaseApproval: false,
      });
    }, 60_000);
    afterAll(async () => {
      await t.close();
    });

    it("judges a limit against the amount on the SPR, and not one cent less", async () => {
      const no = await routed();

      expect((await send("APPROVER", no, "approve")).status).toBe(403);
      expect(await statusOf(no)).toBe("WithApprovers");
      const [refused] = await auditOf(no, "governance.policy.refused");
      expect(refused?.changes).toMatchObject({ amount: "91.91" });

      await taken("OTHER_APPROVER", no, "approve");
      const [row] = await auditOf(no, "workflows.spr.approved");
      expect(row?.changes).toMatchObject({
        group: {
          limitsOn: true,
          approverIds: [personOf("OTHER_APPROVER").userId],
        },
      });
    });
  });
});
