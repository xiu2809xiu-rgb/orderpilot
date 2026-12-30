import {
  DEFAULT_ROLE_PERMISSIONS,
  ROLES,
  errorEnvelopeSchema,
  matrixSchema,
  sessionResponseSchema,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { runSeed } from "../../src/database/seed/run-seed.js";
import {
  API,
  adminByPassword,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const MATRIX = `${API}/governance/matrix`;

describe("governance: the role-permission matrix over HTTP", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
    sessions.set("SYSTEM_ADMIN", await adminByPassword(t));
  });
  afterAll(async () => {
    await t.close();
  });
  const as = (role: Role): Browser => {
    const browser = sessions.get(role);
    if (!browser) throw new Error(`no session for ${role}`);
    return browser;
  };
  const put = (role: Role, path: string, body: object) =>
    call(t, as(role), "put", path, { csrf: true, body });
  const post = (role: Role, path: string, body: object) =>
    call(t, as(role), "post", path, { csrf: true, body });
  const access = async (role: Role) => {
    const res = await call(t, as("SYSTEM_ADMIN"), "get", MATRIX);
    const parsed = matrixSchema.parse((res.body as { data: unknown }).data);
    const found = parsed.roles.find((r) => r.role === role);
    if (!found) throw new Error(`no row for ${role}`);
    return found;
  };

  describe("reading", () => {
    it("returns every role with what the table holds, and the locked cells", async () => {
      const res = await call(t, as("SYSTEM_ADMIN"), "get", MATRIX);
      expect(res.status).toBe(200);
      const matrix = matrixSchema.parse((res.body as { data: unknown }).data);
      expect(matrix.roles.map((r) => r.role)).toEqual([...ROLES]);
      for (const row of matrix.roles) {
        expect(new Set(row.permissions)).toEqual(
          new Set(DEFAULT_ROLE_PERMISSIONS[row.role]),
        );
      }
      expect(matrix.locked.length).toBeGreaterThan(0);
    });

    it("says in the default matrix that the system admin never approves, posts or pays", async () => {
      const admin = await access("SYSTEM_ADMIN");
      for (const permission of [
        "approvals.decide",
        "payments.confirm",
        "payments.post",
      ] as const) {
        expect(admin.permissions).not.toContain(permission);
      }
    });

    it("lets a role that may read the matrix, but not manage it, read but not change it", async () => {
      // No role left after ADR 0058's cut reads the matrix without managing
      // it, so Finance is given the read for this test. Not Warehouse: the
      // direct call below expects Warehouse to be refused the matrix.
      const roles = t.app.get(RolePermissionRepository);
      await roles.grant("FINANCE", "roles.read");
      try {
        expect((await call(t, as("FINANCE"), "get", MATRIX)).status).toBe(200);
        const res = await put(
          "FINANCE",
          `${MATRIX}/SUPPORT/permissions/orders.read`,
          { granted: false },
        );
        expect(res.status).toBe(403);
      } finally {
        await roles.revoke("FINANCE", "roles.read");
      }
    });
  });

  describe("a direct API call without the right", () => {
    it("is refused with the standard envelope and a trace id, and audited", async () => {
      const before = (await auditEvents(t)).filter(
        (e) => e.action === "auth.permission.refused",
      ).length;
      const res = await call(t, as("WAREHOUSE"), "get", MATRIX);
      expect(res.status).toBe(403);
      const { error } = errorEnvelopeSchema.parse(res.body);
      expect(error.code).toBe("FORBIDDEN");
      expect(error.details).toBeNull();
      expect(error.traceId.length).toBeGreaterThan(0);
      const refused = (await auditEvents(t)).filter(
        (e) => e.action === "auth.permission.refused",
      );
      expect(refused.length).toBe(before + 1);
      expect(refused.at(-1)?.traceId).toBe(error.traceId);
    });

    it("is refused for a change too, and nothing changes", async () => {
      const before = await access("SUPPORT");
      const res = await put(
        "SUPPORT",
        `${MATRIX}/SUPPORT/permissions/payments.post`,
        { granted: true },
      );
      expect(res.status).toBe(403);
      expect(await access("SUPPORT")).toEqual(before);
    });

    it("asks for a session first", async () => {
      expect((await call(t, null, "get", MATRIX)).status).toBe(401);
    });
  });

  // Anybody may take a demo sign-in, so it sees the matrix and changes nothing.
  describe("the System admin of a demo sign-in (#730)", () => {
    let demo: Browser;
    beforeAll(async () => {
      demo = await demoSignIn(t, "SYSTEM_ADMIN");
    });
    const matrixFor = async (browser: Browser) => {
      const res = await call(t, browser, "get", MATRIX);
      expect(res.status).toBe(200);
      return (res.body as { data: unknown }).data;
    };

    it("reads the same matrix as the one with a password", async () => {
      expect(await matrixFor(demo)).toEqual(
        await matrixFor(as("SYSTEM_ADMIN")),
      );
    });

    it("is refused each change, which is audited with the reason, and nothing changes", async () => {
      const before = await matrixFor(demo);
      const from = (await auditEvents(t)).length;
      const changes = [
        [
          "put",
          `${MATRIX}/SUPPORT/permissions/orders.read`,
          { granted: false },
        ],
        ["put", `${MATRIX}/SUPPORT/data-scope`, { dataScope: "own" }],
        [
          "post",
          `${MATRIX}/copy`,
          { fromRole: "SUPPORT", toRole: "LOGISTICS" },
        ],
      ] as const;
      for (const [method, path, body] of changes) {
        const res = await call(t, demo, method, path, { csrf: true, body });
        expect(res.status, path).toBe(403);
        expect(errorEnvelopeSchema.parse(res.body).error.code).toBe(
          "FORBIDDEN",
        );
      }

      const written = (await auditEvents(t)).slice(from);
      expect(written).toHaveLength(changes.length);
      for (const event of written) {
        expect(event).toMatchObject({
          action: "auth.permission.refused",
          actor: { kind: "user", role: "SYSTEM_ADMIN" },
          changes: {
            permission: "roles.manage",
            reason: "a demo sign-in never holds this permission",
          },
        });
      }
      expect(await matrixFor(demo)).toEqual(before);
    });

    it("is not told that it may, at its sign-in, later or after a refresh", async () => {
      const rights = async (browser: Browser) => {
        const me = await call(t, browser, "get", `${API}/auth/me`);
        const fresh = await call(t, browser, "post", `${API}/auth/refresh`, {
          csrf: true,
        });
        return [
          browser.session,
          ...[me, fresh].map(
            (res) => sessionResponseSchema.parse(res.body).data,
          ),
        ].map((session) => session.permissions);
      };
      const { permissions } = await access("SYSTEM_ADMIN");
      for (const told of await rights(await demoSignIn(t, "SYSTEM_ADMIN"))) {
        expect(new Set(told)).toEqual(
          new Set(permissions.filter((one) => one !== "roles.manage")),
        );
      }
      for (const told of await rights(await adminByPassword(t))) {
        expect(new Set(told)).toEqual(new Set(permissions));
      }
    });
  });

  describe("changing a permission", () => {
    it("grants and revokes for real, audits each, and the guard follows at once", async () => {
      expect((await call(t, as("SUPPORT"), "get", `${API}/users`)).status).toBe(
        403,
      );
      const grant = await put(
        "SYSTEM_ADMIN",
        `${MATRIX}/SUPPORT/permissions/users.read`,
        { granted: true },
      );
      expect(grant.status).toBe(200);
      expect((await access("SUPPORT")).permissions).toContain("users.read");
      expect((await call(t, as("SUPPORT"), "get", `${API}/users`)).status).toBe(
        200,
      );

      const revoke = await put(
        "SYSTEM_ADMIN",
        `${MATRIX}/SUPPORT/permissions/users.read`,
        { granted: false },
      );
      expect(revoke.status).toBe(200);
      expect((await call(t, as("SUPPORT"), "get", `${API}/users`)).status).toBe(
        403,
      );

      const actions = (await auditEvents(t))
        .filter((e) => e.entityId === "SUPPORT:users.read")
        .map((e) => e.action);
      expect(actions).toEqual([
        "governance.permission.granted",
        "governance.permission.revoked",
      ]);
    });

    it("audits an undo as its own change, and leaves the change it reverses in place", async () => {
      const path = `${MATRIX}/WAREHOUSE/permissions/orders.read`;
      const rows = async () =>
        (await auditEvents(t)).filter(
          (e) => e.entityId === "WAREHOUSE:orders.read",
        );
      const before = (await rows()).length;
      const change = await put("SYSTEM_ADMIN", path, { granted: false });
      expect(change.status).toBe(200);
      const [changed] = (await rows()).slice(before);

      const undo = await put("SYSTEM_ADMIN", path, { granted: true });
      expect(undo.status).toBe(200);
      const both = (await rows()).slice(before);
      expect(both.map((e) => [e.action, e.changes?.granted])).toEqual([
        ["governance.permission.revoked", { from: true, to: false }],
        ["governance.permission.granted", { from: false, to: true }],
      ]);
      expect(both[0]).toEqual(changed);
      expect(both[1]?.id).not.toBe(both[0]?.id);
      expect((await access("WAREHOUSE")).permissions).toContain("orders.read");
    });

    it("writes no audit event when nothing changes", async () => {
      const count = () =>
        auditEvents(t).then(
          (events) =>
            events.filter((e) => e.action.startsWith("governance.")).length,
        );
      const before = await count();
      await put("SYSTEM_ADMIN", `${MATRIX}/SUPPORT/permissions/orders.read`, {
        granted: true,
      });
      expect(await count()).toBe(before);
    });

    /** The refusals of one action recorded since `from` events, newest last (#378). */
    const refusalsSince = async (from: number, action: string) =>
      (await auditEvents(t)).slice(from).filter((e) => e.action === action);

    it("refuses to give the system admin a right to approve, post or pay, and audits each refusal", async () => {
      const from = (await auditEvents(t)).length;
      const permissions = [
        "approvals.decide",
        "payments.confirm",
        "payments.post",
      ];
      for (const permission of permissions) {
        const res = await put(
          "SYSTEM_ADMIN",
          `${MATRIX}/SYSTEM_ADMIN/permissions/${permission}`,
          { granted: true },
        );
        expect(res.status, permission).toBe(409);
      }
      const refused = await refusalsSince(
        from,
        "governance.permission.refused",
      );
      expect(refused).toHaveLength(permissions.length);
      refused.forEach((event, index) => {
        expect(event).toMatchObject({
          actor: { kind: "user", role: "SYSTEM_ADMIN" },
          entityType: "RolePermission",
          entityId: `SYSTEM_ADMIN:${String(permissions[index])}`,
          changes: {
            role: "SYSTEM_ADMIN",
            permission: permissions[index],
            granted: true,
            rule: "locked-cell",
            lock: "never",
          },
        });
      });
    });

    it("refuses to take roles.manage from the system admin, and audits the refusal", async () => {
      const from = (await auditEvents(t)).length;
      const res = await put(
        "SYSTEM_ADMIN",
        `${MATRIX}/SYSTEM_ADMIN/permissions/roles.manage`,
        { granted: false },
      );
      expect(res.status).toBe(409);
      const refused = await refusalsSince(
        from,
        "governance.permission.refused",
      );
      expect(refused).toHaveLength(1);
      expect(refused[0]?.changes).toMatchObject({
        role: "SYSTEM_ADMIN",
        permission: "roles.manage",
        granted: false,
        rule: "locked-cell",
        lock: "always",
      });
    });

    it("rejects a permission or role the platform does not know", async () => {
      const unknownPermission = await put(
        "SYSTEM_ADMIN",
        `${MATRIX}/SUPPORT/permissions/nothing.here`,
        { granted: true },
      );
      expect(unknownPermission.status).toBe(400);
      const unknownRole = await put(
        "SYSTEM_ADMIN",
        `${MATRIX}/NOBODY/permissions/orders.read`,
        { granted: true },
      );
      expect(unknownRole.status).toBe(400);
    });
  });

  describe("the data scope", () => {
    it("starts with the product manager on their brands", async () => {
      expect((await access("PRODUCT_MANAGER")).dataScope).toBe("brands");
      expect((await access("FINANCE")).dataScope).toBe("all");
    });

    it("changes and is audited", async () => {
      const res = await put("SYSTEM_ADMIN", `${MATRIX}/APPROVER/data-scope`, {
        dataScope: "own",
      });
      expect(res.status).toBe(200);
      expect((await access("APPROVER")).dataScope).toBe("own");
      const event = (await auditEvents(t)).find(
        (e) => e.action === "governance.data-scope.changed",
      );
      expect(event?.entityId).toBe("APPROVER");
    });

    it("audits an undo as its own change, after the change it reverses", async () => {
      const path = `${MATRIX}/LOGISTICS/data-scope`;
      const rows = async () =>
        (await auditEvents(t)).filter(
          (e) =>
            e.action === "governance.data-scope.changed" &&
            e.entityId === "LOGISTICS",
        );
      const before = (await rows()).length;
      for (const dataScope of ["own", "all"]) {
        expect((await put("SYSTEM_ADMIN", path, { dataScope })).status).toBe(
          200,
        );
      }
      expect(
        (await rows()).slice(before).map((e) => e.changes?.dataScope),
      ).toEqual([
        { from: "all", to: "own" },
        { from: "own", to: "all" },
      ]);
    });
  });

  describe("copying a role", () => {
    it("makes the target hold the permissions the source holds", async () => {
      const res = await post("SYSTEM_ADMIN", `${MATRIX}/copy`, {
        fromRole: "SUPPORT",
        toRole: "LOGISTICS",
      });
      expect(res.status).toBe(200);
      const [source, target] = [
        await access("SUPPORT"),
        await access("LOGISTICS"),
      ];
      expect(new Set(target.permissions)).toEqual(new Set(source.permissions));
      const events = (await auditEvents(t)).filter(
        (e) => e.action === "governance.role.copied",
      );
      expect(events).toHaveLength(1);
    });

    it("leaves the target's data scope as it was, as no list reads it (#268)", async () => {
      const before = (await access("LOGISTICS")).dataScope;
      const source = (await access("PRODUCT_MANAGER")).dataScope;
      expect(source, "the two scopes differ, so a copy would show").not.toBe(
        before,
      );
      const res = await post("SYSTEM_ADMIN", `${MATRIX}/copy`, {
        fromRole: "PRODUCT_MANAGER",
        toRole: "LOGISTICS",
      });
      expect(res.status).toBe(200);
      expect((await access("LOGISTICS")).dataScope).toBe(before);
      const copied = (await auditEvents(t)).filter(
        (e) =>
          e.action === "governance.role.copied" && e.entityId === "LOGISTICS",
      );
      expect(copied.at(-1)?.changes).not.toHaveProperty("dataScope");
    });

    it("refuses a copy onto itself, and a copy that would break a locked cell, and audits both", async () => {
      const from = (await auditEvents(t)).length;
      const same = await post("SYSTEM_ADMIN", `${MATRIX}/copy`, {
        fromRole: "FINANCE",
        toRole: "FINANCE",
      });
      expect(same.status).toBe(409);
      const onAdmin = await post("SYSTEM_ADMIN", `${MATRIX}/copy`, {
        fromRole: "FINANCE",
        toRole: "SYSTEM_ADMIN",
      });
      expect(onAdmin.status).toBe(409);
      const refused = (await auditEvents(t))
        .slice(from)
        .filter((e) => e.action === "governance.role.copy.refused");
      expect(refused).toHaveLength(2);
      expect(refused[0]).toMatchObject({
        entityType: "Role",
        entityId: "FINANCE",
        changes: { fromRole: "FINANCE", toRole: "FINANCE", rule: "same-role" },
      });
      expect(refused[1]).toMatchObject({
        entityType: "Role",
        entityId: "SYSTEM_ADMIN",
        changes: {
          fromRole: "FINANCE",
          toRole: "SYSTEM_ADMIN",
          rule: "locked-cell",
          lock: "never",
        },
      });
      expect((await access("SYSTEM_ADMIN")).permissions).toContain(
        "roles.manage",
      );
    });
  });

  describe("masking on the server", () => {
    const sample = (role: Role) =>
      call(t, as(role), "get", `${API}/governance/masking/sample`);

    it("sends the note in full to a role the rule lists", async () => {
      const res = await sample("SUPPORT");
      expect(res.status).toBe(200);
      const body = res.body as {
        data: {
          records: { note: { masked: boolean; value: string | null } }[];
        };
        meta: { mock: boolean };
      };
      expect(body.meta.mock).toBe(true);
      expect(body.data.records[0]?.note.masked).toBe(false);
      expect(body.data.records[0]?.note.value).toBeTruthy();
    });

    it("never puts the note in the response for a role it hides it from", async () => {
      const visible = await sample("SUPPORT");
      const notes = (
        visible.body as { data: { records: { note: { value: string } }[] } }
      ).data.records.map((r) => r.note.value);
      const res = await sample("WAREHOUSE");
      expect(res.status).toBe(200);
      for (const note of notes) expect(res.text).not.toContain(note);
      const first = (
        res.body as {
          data: { records: { note: { masked: boolean; reason: string } }[] };
        }
      ).data.records[0];
      expect(first?.note).toMatchObject({
        masked: true,
        value: null,
        reason: "role",
      });
    });

    // F-8: the rule's roles are a row of the matrix, not code.
    const NOTE = "masking.customerNote";
    const noteCell = (role: Role) => `${MATRIX}/${role}/permissions/${NOTE}`;
    interface Sample {
      data: {
        rules: { field: string; visibleTo: Role[] }[];
        records: {
          note: { masked: boolean; value: string | null; reason: string };
        }[];
      };
    }
    const sampleOf = async (role: Role) => (await sample(role)).body as Sample;
    const noteRule = (body: Sample) =>
      body.data.rules.find((rule) => rule.field === "sample.customerNote");

    it("takes who sees the note from the matrix", async () => {
      const res = await call(t, as("SYSTEM_ADMIN"), "get", MATRIX);
      const matrix = matrixSchema.parse((res.body as { data: unknown }).data);
      const holders = matrix.roles
        .filter((access) =>
          (access.permissions as readonly string[]).includes(NOTE),
        )
        .map((access) => access.role);
      expect(holders.length).toBeGreaterThan(0);
      expect(noteRule(await sampleOf("SUPPORT"))?.visibleTo).toEqual(holders);
    });

    it("hides the note from a role the matrix stops showing it to, with the reason", async () => {
      const change = await put("SYSTEM_ADMIN", noteCell("SUPPORT"), {
        granted: false,
      });
      expect(change.status).toBe(200);
      try {
        const body = await sampleOf("SUPPORT");
        expect(noteRule(body)?.visibleTo).not.toContain("SUPPORT");
        expect(body.data.records.length).toBeGreaterThan(0);
        for (const record of body.data.records) {
          expect(record.note).toMatchObject({
            masked: true,
            value: null,
            reason: "role",
          });
        }
      } finally {
        await put("SYSTEM_ADMIN", noteCell("SUPPORT"), { granted: true });
      }
    });

    it("shows the note to a role the matrix starts showing it to", async () => {
      const change = await put("SYSTEM_ADMIN", noteCell("WAREHOUSE"), {
        granted: true,
      });
      expect(change.status).toBe(200);
      try {
        const body = await sampleOf("WAREHOUSE");
        expect(noteRule(body)?.visibleTo).toContain("WAREHOUSE");
        expect(body.data.records[0]?.note.masked).toBe(false);
        expect(body.data.records[0]?.note.value).toBeTruthy();
      } finally {
        await put("SYSTEM_ADMIN", noteCell("WAREHOUSE"), { granted: false });
      }
    });
  });

  describe("what data may go to which AI provider", () => {
    const check = (body: object) =>
      post("SYSTEM_ADMIN", `${API}/governance/ai-destinations/check`, body);

    it("lists a rule for every provider, synthetic data only", async () => {
      const res = await call(
        t,
        as("SYSTEM_ADMIN"),
        "get",
        `${API}/governance/ai-destinations`,
      );
      expect(res.status).toBe(200);
      const rules = (res.body as { data: { origins: string[] }[] }).data;
      expect(rules).toHaveLength(4);
      for (const rule of rules) expect(rule.origins).toEqual(["synthetic"]);
    });

    it("allows synthetic data and refuses real data, with a reason", async () => {
      const allowed = await check({
        provider: "bedrock",
        classification: "restricted",
        origin: "synthetic",
      });
      expect(
        (allowed.body as { data: { allowed: boolean } }).data.allowed,
      ).toBe(true);
      const refused = await check({
        provider: "bedrock",
        classification: "internal",
        origin: "real",
      });
      expect(
        (refused.body as { data: { allowed: boolean; rule: string } }).data,
      ).toMatchObject({ allowed: false, rule: "synthetic-data-only" });
    });

    it("treats Claude as the others: synthetic data only", async () => {
      const refused = await check({
        provider: "anthropic",
        classification: "internal",
        origin: "real",
      });
      expect(
        (refused.body as { data: { allowed: boolean; rule: string } }).data,
      ).toMatchObject({ allowed: false, rule: "synthetic-data-only" });
    });
  });

  describe("the seed and a permission revoked on purpose (F-8)", () => {
    /** Runs the real seed, as `pnpm db:seed` does, and returns its matrix line. */
    const seed = async () => {
      const lines: string[] = [];
      await runSeed(testConfig(), (line) => lines.push(line));
      return lines.find((line) => line.startsWith("seed role permissions:"));
    };
    const cell = (role: Role, permission: string) =>
      `${MATRIX}/${role}/permissions/${permission}`;
    /** Takes a pair out of the table without the matrix, as a story that adds a default finds it. */
    const removeQuietly = (role: Role, permission: Permission) =>
      t.app.get(RolePermissionRepository).revoke(role, permission);

    it("keeps a permission revoked on the matrix revoked through the next seed", async () => {
      const path = cell("WAREHOUSE", "exceptions.read");
      expect((await put("SYSTEM_ADMIN", path, { granted: false })).status).toBe(
        200,
      );
      try {
        await seed();
        expect((await access("WAREHOUSE")).permissions).not.toContain(
          "exceptions.read",
        );
      } finally {
        await put("SYSTEM_ADMIN", path, { granted: true });
      }
    });

    it("keeps what a copy took away revoked through the next seed", async () => {
      // Whatever Support holds that Warehouse does not: the copy takes it all.
      const source = new Set((await access("WAREHOUSE")).permissions);
      const taken = (await access("SUPPORT")).permissions.filter(
        (permission) => !source.has(permission),
      );
      expect(taken.length).toBeGreaterThan(0);
      const copy = await post("SYSTEM_ADMIN", `${MATRIX}/copy`, {
        fromRole: "WAREHOUSE",
        toRole: "SUPPORT",
      });
      expect(copy.status).toBe(200);
      try {
        await seed();
        const held: readonly string[] = (await access("SUPPORT")).permissions;
        for (const permission of taken) {
          expect(held, permission).not.toContain(permission);
        }
      } finally {
        for (const permission of taken) {
          await put("SYSTEM_ADMIN", cell("SUPPORT", permission), {
            granted: true,
          });
        }
      }
    });

    it("says in its log how many default pairs stay revoked, and counts no other pair", async () => {
      /** How many the seed's line says stay out: none when it says nothing. */
      const staysOut = (line: string | undefined) =>
        Number(
          /, and (\d+) revoked on purpose stays? out$/.exec(line ?? "")?.[1] ??
            0,
        );
      const before = staysOut(await seed());
      const path = cell("WAREHOUSE", "tracker.read");
      // Not a default for Warehouse, so the log must not count it.
      const other = cell("WAREHOUSE", "users.read");
      for (const granted of [true, false]) {
        expect((await put("SYSTEM_ADMIN", other, { granted })).status).toBe(
          200,
        );
      }
      expect((await put("SYSTEM_ADMIN", path, { granted: false })).status).toBe(
        200,
      );
      try {
        expect(staysOut(await seed())).toBe(before + 1);
      } finally {
        await put("SYSTEM_ADMIN", path, { granted: true });
      }
    });

    it("still adds a default pair that is missing with no revocation, as a new default would be", async () => {
      await removeQuietly("LOGISTICS", "tracker.read");
      await seed();
      expect((await access("LOGISTICS")).permissions).toContain("tracker.read");
    });

    it("gives an existing database the approver's four reads (ADR 0058 step 4), and keeps one an administrator revoked", async () => {
      const reads = [
        "aiUsage.read",
        "exceptions.read",
        "insights.read",
        "workflows.inboxes.any",
      ] as const;
      // The administrator revokes one on the matrix, which records it, and
      // the other three are taken out with no record, as a database made
      // before this step holds none of the four for the approver.
      const revoked = cell("APPROVER", "aiUsage.read");
      expect(
        (await put("SYSTEM_ADMIN", revoked, { granted: false })).status,
      ).toBe(200);
      for (const permission of reads)
        await removeQuietly("APPROVER", permission);
      expect((await access("APPROVER")).permissions).not.toContain(
        "insights.read",
      );
      try {
        await seed();
        const held: readonly string[] = (await access("APPROVER")).permissions;
        expect(held).toEqual(
          expect.arrayContaining([
            "exceptions.read",
            "insights.read",
            "workflows.inboxes.any",
          ]),
        );
        expect(held).not.toContain("aiUsage.read");
      } finally {
        await put("SYSTEM_ADMIN", revoked, { granted: true });
        await seed();
      }
      expect((await access("APPROVER")).permissions).toEqual(
        expect.arrayContaining([...reads]),
      );
    });

    it("forgets a revocation once the permission is granted again", async () => {
      const path = cell("FINANCE", "tracker.read");
      for (const granted of [false, true]) {
        expect((await put("SYSTEM_ADMIN", path, { granted })).status).toBe(200);
      }
      await removeQuietly("FINANCE", "tracker.read");
      await seed();
      expect((await access("FINANCE")).permissions).toContain("tracker.read");
    });

    it("forgets a revocation when a copy gives the permission back", async () => {
      const path = cell("WAREHOUSE", "exceptions.read");
      expect((await put("SYSTEM_ADMIN", path, { granted: false })).status).toBe(
        200,
      );
      const copy = await post("SYSTEM_ADMIN", `${MATRIX}/copy`, {
        fromRole: "SUPPORT",
        toRole: "WAREHOUSE",
      });
      expect(copy.status).toBe(200);
      await removeQuietly("WAREHOUSE", "exceptions.read");
      await seed();
      expect((await access("WAREHOUSE")).permissions).toContain(
        "exceptions.read",
      );
    });
  });
});
