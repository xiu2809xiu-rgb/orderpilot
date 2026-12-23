import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import { Database } from "../../src/database/database.js";
import { nestOptions } from "../../src/bootstrap/nest-options.js";
import { runMarkers } from "../../src/database/markers/run-markers.js";
import { runSeed } from "../../src/database/seed/run-seed.js";
import { testInfrastructureEnv } from "../support/infrastructure.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { MarkersModule } from "../../src/database/markers/markers.module.js";

const MIGRATION = "20261122090000_workflows_move_role_references_to_approver";

interface EventRow {
  sequence: string;
  actorKind: string;
  actorLabel: string | null;
  action: string;
  entityId: string;
  prevHash: string | null;
}

describe("the migration markers at deploy time, with no seed (#466)", () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
  });
  afterEach(async () => {
    await resetTestData({ seed: false });
  });
  afterAll(async () => {
    await client.end();
    await resetTestData();
  });

  /** The same small application the deploy step starts, for the test's own reads and writes. */
  function openContext(): ReturnType<
    typeof NestFactory.createApplicationContext
  > {
    return NestFactory.createApplicationContext(
      MarkersModule.register(testConfig()),
      nestOptions({ logger: false, abortOnError: false }),
    );
  }

  /** What a data migration leaves when it runs: a marker row and no audit event. */
  async function leaveMarkers(...kinds: string[]): Promise<void> {
    const app = await openContext();
    try {
      for (const kind of kinds) {
        await app.get(Database).client.migrationMarker.create({
          data: {
            migration: MIGRATION,
            action: "workflows.sla.changed",
            entityType: "WorkflowTaskSla",
            entityId: kind,
            changes: {
              before: { escalateToRole: "MANAGEMENT" },
              after: { escalateToRole: "APPROVER" },
            },
          },
        });
      }
    } finally {
      await app.close();
    }
  }

  async function events(): Promise<EventRow[]> {
    const { rows } = await client.query<EventRow>(
      `SELECT "sequence", "actorKind", "actorLabel", "action", "entityId", "prevHash"
       FROM "AuditEvent" ORDER BY "sequence"`,
    );
    return rows;
  }

  async function chainIsValid(): Promise<boolean> {
    const app = await openContext();
    try {
      return (await app.get(AuditService).verify()).ok;
    } finally {
      await app.close();
    }
  }

  it("writes one event for each marker on a database that was never seeded, and the chain verifies", async () => {
    await resetTestData({ seed: false });
    await leaveMarkers("CONFIRM_PAYMENT", "SEND_PI");
    expect(await events()).toEqual([]);

    await expect(runMarkers(testConfig())).resolves.toBe(2);

    const written = await events();
    expect(written.map((e) => [e.action, e.entityId])).toEqual([
      ["workflows.sla.changed", "CONFIRM_PAYMENT"],
      ["workflows.sla.changed", "SEND_PI"],
    ]);
    expect(written.every((e) => e.actorKind === "system")).toBe(true);
    expect(written.every((e) => e.actorLabel === "migration")).toBe(true);
    // No genesis event is needed: the first marker event starts the chain.
    expect(written[0]?.prevHash).toBeNull();
    expect(await chainIsValid()).toBe(true);
  });

  /**
   * The file the migrate image runs, started as its own process: a wrong env
   * load, config call or missing step in it fails here and nowhere else.
   * tsx runs the source, which works because the injection tokens are explicit.
   */
  function runEntryPoint(): {
    status: number | null;
    stdout: string;
    stderr: string;
  } {
    const apiDir = fileURLToPath(new URL("../..", import.meta.url));
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "src/database/markers/record-migration-markers.ts"],
      {
        cwd: apiDir,
        env: { ...process.env, ...testInfrastructureEnv() },
        encoding: "utf8",
        timeout: 90_000,
      },
    );
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  it("the entry point the images run records the events, and a second run records none", async () => {
    await resetTestData({ seed: false });
    await leaveMarkers("CONFIRM_PAYMENT", "SEND_PI");

    const first = runEntryPoint();
    expect(first.stderr).toBe("");
    expect(first.status).toBe(0);
    expect(first.stdout).toBe(
      "migration markers: 2 migration changes recorded in the audit trail\n",
    );
    const written = await events();
    expect(written.map((e) => [e.actorKind, e.action, e.entityId])).toEqual([
      ["system", "workflows.sla.changed", "CONFIRM_PAYMENT"],
      ["system", "workflows.sla.changed", "SEND_PI"],
    ]);

    const second = runEntryPoint();
    expect(second.status).toBe(0);
    expect(second.stdout).toBe(
      "migration markers: 0 migration changes recorded in the audit trail\n",
    );
    expect(await events()).toHaveLength(2);
  }, 180_000);

  it("writes none the second time", async () => {
    await resetTestData({ seed: false });
    await leaveMarkers("CONFIRM_PAYMENT", "SEND_PI");
    await expect(runMarkers(testConfig())).resolves.toBe(2);
    const afterFirst = (await events()).length;

    await expect(runMarkers(testConfig())).resolves.toBe(0);

    expect(await events()).toHaveLength(afterFirst);
  });

  it("writes nothing on a migrated database that has no markers", async () => {
    await resetTestData({ seed: false });
    await expect(runMarkers(testConfig())).resolves.toBe(0);
    expect(await events()).toEqual([]);
  });

  it("leaves a chain that still verifies when the seed runs afterwards, and the seed adds no marker event", async () => {
    await resetTestData({ seed: false });
    await leaveMarkers("CONFIRM_PAYMENT");
    await runMarkers(testConfig());
    const lines: string[] = [];

    await runSeed(testConfig(), (line) => lines.push(line));

    expect(lines.at(-1)).toBe(
      "seed migration markers: 0 migration changes recorded in the audit trail",
    );
    const actions = (await events()).map((e) => e.action);
    expect(actions.filter((a) => a === "workflows.sla.changed")).toHaveLength(
      1,
    );
    expect(actions).toContain("system.seeded");
    expect(await chainIsValid()).toBe(true);
  });
});
