import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { resetTestData } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

// Prisma closes an interactive transaction after 5 seconds. A send waits on a
// mail server while it holds a row lock, so Database.transaction takes a
// longer timeout (P-87 step 2, ADR 0104).
describe("Database.transaction with a longer timeout", () => {
  let t: TestContext;
  let database: Database;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
    database = t.app.get(Database);
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  const sleep = (seconds: number) => async (): Promise<string> => {
    await database.client
      .$queryRaw`SELECT 1 AS ok FROM pg_sleep(${seconds}::float8)`;
    return "done";
  };

  it("lets work that takes longer than five seconds finish", async () => {
    await expect(
      database.transaction(sleep(5.5), { timeoutMs: 20_000 }),
    ).resolves.toBe("done");
  }, 30_000);

  it("closes the same work at five seconds when no timeout is given", async () => {
    await expect(database.transaction(sleep(5.5))).rejects.toThrow(
      /transaction/i,
    );
  }, 30_000);

  it("ignores the option of a call that joins an open transaction", async () => {
    const result = await database.transaction(
      async () => database.transaction(sleep(0.1), { timeoutMs: 1 }),
      { timeoutMs: 20_000 },
    );
    expect(result).toBe("done");
  });
});
