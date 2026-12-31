import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
    // Somebody's own change, which a whole seed would put back.
    const [user] = await client().user.findMany({ take: 1 });
    await client().user.update({
      where: { id: user?.id ?? "" },
      data: { displayName: "Changed By Hand" },
    });

    await expect(runNewPermissions(testConfig())).resolves.toBe(
      `added 2 of ${String(DEFAULTS.length)} default pairs to the matrix`,
    );

    expect((await held()).sort()).toEqual(DEFAULTS);
    const events = await written();
    expect(
      events.map((e) => [e.actorKind, e.actorLabel, e.entityType, e.entityId]),
    ).toEqual(
      expect.arrayContaining([
        ["system", "release", "RolePermission", "SUPPORT:auditPacks.build"],
        ["system", "release", "RolePermission", "FINANCE:auditPacks.build"],
      ]),
    );
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.summary)).toContain(
      "The release gave auditPacks.build to Support, a default of that role",
    );
    expect(events[0]?.changes).toMatchObject({
      permission: "auditPacks.build",
      granted: { from: false, to: true },
    });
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
