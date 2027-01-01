import { readFileSync } from "node:fs";
import { DEFAULT_TASK_SLAS } from "@orderpilot/shared";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

const MIGRATION_SQL = readFileSync(
  new URL(
    "../../prisma/migrations/20270101080000_workflows_spr_task_timing/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const KINDS = ["HAND_BACK_SPR", "ROUTE_SPR"];

describe("the timing of the SPR's two new tasks, which a release brings without a seed (ADR 0086)", () => {
  let client: pg.Client;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
    await resetTestData();
  });

  async function timings() {
    const { rows } = await client.query<Record<string, unknown>>(
      `SELECT "taskKind", "dueAfterMinutes", "remindBeforeMinutes", "escalateAfterMinutes", "escalateToRole"
       FROM "WorkflowTaskSla" WHERE "taskKind" = ANY($1) ORDER BY "taskKind"`,
      [KINDS],
    );
    return rows;
  }

  it("is the seed's, whichever comes first, and never takes back what an administrator set", async () => {
    await expect(timings()).resolves.toEqual([]);
    await client.query(MIGRATION_SQL);
    const expected = KINDS.map((kind) =>
      DEFAULT_TASK_SLAS.find((sla) => sla.taskKind === kind),
    );
    await expect(timings()).resolves.toEqual(expected);

    // Then the seed, as on a server that is seeded after its release.
    await resetTestData();
    await expect(timings()).resolves.toEqual(expected);

    await client.query(
      `UPDATE "WorkflowTaskSla" SET "dueAfterMinutes" = 999 WHERE "taskKind" = 'ROUTE_SPR'`,
    );
    await client.query(MIGRATION_SQL);
    const kept = (await timings()).find((row) => row.taskKind === "ROUTE_SPR");
    expect(kept).toMatchObject({ dueAfterMinutes: 999 });
  });
});
