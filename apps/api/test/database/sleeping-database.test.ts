import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Database } from "../../src/database/database.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

// The live database sleeps while nothing asks it, and closes its connections
// then (ADR 0112). The process that held them must not notice until the next
// question, and that one must be answered.
describe("a database that has gone to sleep", () => {
  let t: TestContext;
  let database: Database;
  const other = new pg.Client({ connectionString: testConfig().database.url });

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
    database = t.app.get(Database);
    await other.connect();
  });
  afterAll(async () => {
    await other.end();
    await t.close();
    await resetTestData();
  });

  /** The connections to this database that are not the test's own. */
  async function connections(): Promise<number> {
    const { rows } = await other.query<{ open: number }>(
      `SELECT count(*)::int AS open FROM pg_stat_activity
       WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );
    return rows[0]?.open ?? 0;
  }

  it("answers the next question on a new connection", async () => {
    // Four at once, so that the pool holds more than one.
    await Promise.all(Array.from({ length: 4 }, () => database.ping()));
    expect(await connections()).toBeGreaterThan(0);

    await other.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );
    await vi.waitFor(async () => {
      expect(await connections()).toBe(0);
    });
    // The pool hears of it from the socket, a moment later.
    await new Promise((resolve) => setTimeout(resolve, 200));

    await expect(database.ping()).resolves.toBeUndefined();
    await expect(
      database.transaction(() => database.client.user.count()),
    ).resolves.toBe(0);
  });
});
