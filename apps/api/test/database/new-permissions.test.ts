import { AsyncLocalStorage } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  DEFAULT_ROLE_PERMISSIONS,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { AuditService } from "../../src/audit/audit.service.js";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { Database } from "../../src/database/database.js";
import { runNewPermissions } from "../../src/database/permissions/run-new-permissions.js";
import { runSeed } from "../../src/database/seed/run-seed.js";
import { testInfrastructureEnv } from "../support/infrastructure.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

const DEFAULTS = Object.entries(DEFAULT_ROLE_PERMISSIONS)
  .flatMap(([role, held]) => held.map((name) => `${role}:${name}`))
  .sort();

describe("the permissions that are new with a release (#804)", () => {
  let t: TestContext;

  beforeAll(async () => {
    t = await createTestContext();
  });
  beforeEach(async () => {
    await resetTestData();
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  const client = () => t.app.get(Database).client;
  const held = async () =>
    (await client().rolePermission.findMany()).map(
      (row) => `${row.role}:${row.permission}`,
    );
  /** Takes a pair out with no record, as a database from before its story has it. */
  const lack = (role: Role, permission: Permission) =>
    t.app
      .get(RolePermissionRepository, { strict: false })
      .revoke(role, permission);
  const written = () =>
    client().auditEvent.findMany({
      where: { action: "governance.permission.granted" },
      orderBy: { sequence: "asc" },
    });

  it("reach the roles that hold them by default, each with its audit event, and nothing else is seeded", async () => {
    await lack("SUPPORT", "auditPacks.build");
    await lack("FINANCE", "auditPacks.build");
    await lack("PRODUCT_MANAGER", "spr.raise");
    // Somebody's own change, which a whole seed would put back.
    const [user] = await client().user.findMany({ take: 1 });
    await client().user.update({
      where: { id: user?.id ?? "" },
      data: { displayName: "Changed By Hand" },
    });

    await expect(runNewPermissions(testConfig())).resolves.toBe(
      `added 3 of ${String(DEFAULTS.length)} default pairs to the matrix`,
    );

    expect((await held()).sort()).toEqual(DEFAULTS);
    const events = await written();
    expect(
      events.map((e) => [e.actorKind, e.actorLabel, e.entityType, e.entityId]),
    ).toEqual(
      expect.arrayContaining([
        ["system", "release", "RolePermission", "SUPPORT:auditPacks.build"],
        ["system", "release", "RolePermission", "FINANCE:auditPacks.build"],
        ["system", "release", "RolePermission", "PRODUCT_MANAGER:spr.raise"],
      ]),
    );
    expect(events).toHaveLength(3);
    expect(events.map((e) => e.summary)).toContain(
      "The release gave auditPacks.build to Support, a default of that role",
    );
    for (const { changes } of events)
      expect(changes).toMatchObject({ granted: { from: false, to: true } });
    const kept = await client().user.findUnique({
      where: { id: user?.id ?? "" },
    });
    expect(kept?.displayName).toBe("Changed By Hand");
    const audit = t.app.get(AuditService, { strict: false });
    expect((await audit.verify()).ok).toBe(true);
  });

  it("are given once: a release that brings none writes nothing", async () => {
    const before = await client().auditEvent.count();
    await expect(runNewPermissions(testConfig())).resolves.toBe(
      `the matrix holds all ${String(DEFAULTS.length)} default pairs`,
    );
    expect(await client().auditEvent.count()).toBe(before);
  });

  it("leave out what somebody revoked", async () => {
    await lack("SUPPORT", "auditPacks.build");
    await client().revokedRolePermission.create({
      data: { role: "SUPPORT", permission: "auditPacks.build" },
    });
    await expect(runNewPermissions(testConfig())).resolves.toMatch(
      /, and 1 revoked on purpose stays out$/,
    );
    expect(await held()).not.toContain("SUPPORT:auditPacks.build");
    expect(await written()).toEqual([]);
  });

  // The version before still serves while the step runs, so somebody can be
  // revoking a permission in that moment.
  it("leave out what is being revoked while they are given", async () => {
    const waiting = async () => {
      const [row] = await client().$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      return row?.n;
    };
    // The release comes from outside the transaction that revokes.
    const fromOutside = AsyncLocalStorage.snapshot();
    const release = await t.app.get(Database).transaction(
      async () => {
        await lack("SUPPORT", "auditPacks.build");
        await client().revokedRolePermission.create({
          data: { role: "SUPPORT", permission: "auditPacks.build" },
        });
        const said = fromOutside(() => runNewPermissions(testConfig()));
        await vi.waitFor(
          async () => {
            expect(await fromOutside(waiting)).toBe(1);
          },
          { timeout: 20_000, interval: 25 },
        );
        return { said };
      },
      { timeoutMs: 25_000 },
    );
    await expect(release.said).resolves.toMatch(
      /, and 1 revoked on purpose stays out$/,
    );
    expect(await held()).not.toContain("SUPPORT:auditPacks.build");
    expect(await written()).toEqual([]);
  }, 40_000);

  it("are given with their audit events or not at all", async () => {
    await lack("SUPPORT", "auditPacks.build");
    const record = vi
      .spyOn(AuditService.prototype, "record")
      .mockRejectedValueOnce(new Error("the trail is closed"));
    try {
      await expect(runNewPermissions(testConfig())).rejects.toThrow(
        "the trail is closed",
      );
    } finally {
      record.mockRestore();
    }
    expect(await held()).not.toContain("SUPPORT:auditPacks.build");

    await runNewPermissions(testConfig());
    expect(await held()).toContain("SUPPORT:auditPacks.build");
    expect(await written()).toHaveLength(1);
  });

  it("come with the repair of a locked cell, under the seed's name", async () => {
    await client().rolePermission.create({
      data: { role: "SYSTEM_ADMIN", permission: "approvals.decide" },
    });
    await expect(runNewPermissions(testConfig())).resolves.toBe(
      `the matrix holds all ${String(DEFAULTS.length)} default pairs; repaired 1 locked cell`,
    );
    expect((await held()).sort()).toEqual(DEFAULTS);
    const events = await client().auditEvent.findMany({
      where: { entityType: "RolePermission" },
    });
    expect(events.map((e) => [e.action, e.actorLabel, e.entityId])).toEqual([
      [
        "governance.permission.revoked",
        "seed",
        "SYSTEM_ADMIN:approvals.decide",
      ],
    ]);
  });

  it("fill a new server's empty matrix without a word in the audit trail, and its first seed follows", async () => {
    await resetTestData({ seed: false });
    await runNewPermissions(testConfig());
    expect((await held()).sort()).toEqual(DEFAULTS);
    expect(await client().auditEvent.count()).toBe(0);
    await runSeed(testConfig());
    expect((await held()).sort()).toEqual(DEFAULTS);
    expect(
      (await client().auditEvent.findMany({ orderBy: { sequence: "asc" } }))[0]
        ?.action,
    ).toBe("system.seeded");
  });

  // Started as its own process: a wrong setting or a missing step in the file
  // itself fails here and nowhere else.
  it("come with the script that the server runs", async () => {
    await lack("SUPPORT", "auditPacks.build");
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "src/database/permissions/give-new-permissions.ts"],
      {
        cwd: fileURLToPath(new URL("../..", import.meta.url)),
        env: { ...process.env, ...testInfrastructureEnv() },
        encoding: "utf8",
        timeout: 90_000,
      },
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      `permissions: added 1 of ${String(DEFAULTS.length)} default pairs to the matrix\n`,
    );
    expect(await held()).toContain("SUPPORT:auditPacks.build");
  }, 100_000);
});
