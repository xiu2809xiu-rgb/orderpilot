import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Database } from "./database.js";
import type { PrismaService, TableName } from "./prisma.service.js";

afterEach(() => {
  vi.restoreAllMocks();
});

/** A client whose transaction commits when the work resolves and rolls back when it throws, and says so in `steps`. */
function setup(options: { commitFails?: boolean } = {}) {
  const steps: string[] = [];
  const shared = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      steps.push("begin");
      try {
        const result = await work({ tx: true });
        if (options.commitFails) throw new Error("commit");
        steps.push("commit");
        return result;
      } catch (error) {
        steps.push("rollback");
        throw error;
      }
    },
  };
  let note: (table: TableName) => void = () => undefined;
  const prisma = {
    client: shared,
    noteWrites: (listener: (table: TableName) => void) => {
      note = listener;
    },
  };
  const database = new Database(prisma as unknown as PrismaService);
  /** A query that changed a row of these tables has just answered. */
  const wrote = (...tables: TableName[]) => {
    for (const table of tables) note(table);
  };
  const step = (name: string) => () => {
    steps.push(name);
    return Promise.resolve();
  };
  return { database, steps, step, wrote };
}

describe("Database.afterCommit", () => {
  it("runs the work after the commit, in the order it was asked for, before the transaction answers", async () => {
    const { database, steps, step } = setup();
    const answer = await database.transaction(async () => {
      await database.afterCommit(step("first"));
      await database.afterCommit(step("second"));
      steps.push("work");
      return 7;
    });
    expect(answer).toBe(7);
    expect(steps).toEqual(["begin", "work", "commit", "first", "second"]);
  });

  it("runs the work outside the transaction, where a query uses the shared client", async () => {
    const { database } = setup();
    let inside: boolean | null = null;
    await database.transaction(() =>
      database.afterCommit(() => {
        inside = database.inTransaction;
        return Promise.resolve();
      }),
    );
    expect(inside).toBe(false);
  });

  it("never runs the work when the transaction rolls back or cannot commit", async () => {
    const thrown = setup();
    await expect(
      thrown.database.transaction(async () => {
        await thrown.database.afterCommit(thrown.step("work after"));
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(thrown.steps).toEqual(["begin", "rollback"]);

    const uncommitted = setup({ commitFails: true });
    await expect(
      uncommitted.database.transaction(() =>
        uncommitted.database.afterCommit(uncommitted.step("work after")),
      ),
    ).rejects.toThrow("commit");
    expect(uncommitted.steps).toEqual(["begin", "rollback"]);
  });

  it("waits for the outer transaction when a service inside it opened its own", async () => {
    const { database, steps, step } = setup();
    await database.transaction(async () => {
      await database.transaction(() => database.afterCommit(step("after")));
      steps.push("outer work");
    });
    expect(steps).toEqual(["begin", "outer work", "commit", "after"]);
  });

  it("runs the work at once outside a transaction", async () => {
    const { database, steps, step } = setup();
    await database.afterCommit(step("now"));
    expect(steps).toEqual(["now"]);
  });

  it("logs a failure by its class and goes on: the change is stored, so its caller hears a success", async () => {
    const error = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { database, steps, step } = setup();
    const answer = await database.transaction(async () => {
      await database.afterCommit(() =>
        Promise.reject(new TypeError("PO-IN-4807 is in this text")),
      );
      await database.afterCommit(step("next"));
      return "stored";
    });
    expect(answer).toBe("stored");
    expect(steps).toEqual(["begin", "commit", "next"]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toEqual({ errorName: "TypeError" });
    expect(JSON.stringify(error.mock.calls)).not.toContain("PO-IN-4807");
  });
});

describe("Database.onWritten", () => {
  /** What the listener was told, one entry for each call. */
  function heard(database: Database): TableName[][] {
    const calls: TableName[][] = [];
    database.onWritten((tables) => {
      calls.push([...tables]);
    });
    return calls;
  }

  it("tells the tables of a transaction once, after the commit and before the work that waits for it", async () => {
    const { database, steps, step, wrote } = setup();
    database.onWritten((tables) => {
      steps.push(`written: ${[...tables].join(", ")}`);
    });
    await database.transaction(async () => {
      await database.afterCommit(step("after"));
      wrote("WorkflowTask", "SalesOrder");
      await Promise.resolve();
      wrote("WorkflowTask");
    });
    expect(steps).toEqual([
      "begin",
      "commit",
      "written: WorkflowTask, SalesOrder",
      "after",
    ]);
  });

  it("tells nothing when the transaction rolls back or cannot commit", async () => {
    const thrown = setup();
    const afterThrow = heard(thrown.database);
    await expect(
      thrown.database.transaction(() => {
        thrown.wrote("SalesOrder");
        return Promise.reject(new Error("no"));
      }),
    ).rejects.toThrow("no");
    expect(afterThrow).toEqual([]);

    const uncommitted = setup({ commitFails: true });
    const afterFailure = heard(uncommitted.database);
    await expect(
      uncommitted.database.transaction(() => {
        uncommitted.wrote("SalesOrder");
        return Promise.resolve();
      }),
    ).rejects.toThrow("commit");
    expect(afterFailure).toEqual([]);
  });

  it("tells nothing of a transaction that only read", async () => {
    const { database } = setup();
    const calls = heard(database);
    await database.transaction(() => Promise.resolve());
    expect(calls).toEqual([]);
  });

  it("tells at once of a change made outside a transaction", () => {
    const { database, wrote } = setup();
    const calls = heard(database);
    wrote("Draft");
    wrote("Draft");
    expect(calls).toEqual([["Draft"], ["Draft"]]);
  });

  it("keeps two transactions that run at the same time apart", async () => {
    const { database, wrote } = setup();
    const calls = heard(database);
    await Promise.all([
      database.transaction(async () => {
        await Promise.resolve();
        wrote("SalesOrder");
      }),
      database
        .transaction(async () => {
          wrote("Document");
          await Promise.resolve();
          throw new Error("no");
        })
        .catch(() => undefined),
    ]);
    expect(calls).toEqual([["SalesOrder"]]);
  });

  it("logs a listener that throws by the class of the error, tells the next one, and the caller hears a success", async () => {
    const error = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { database, wrote } = setup();
    database.onWritten(() => {
      throw new TypeError("PO-IN-4807 is in this text");
    });
    const calls = heard(database);
    await expect(
      database.transaction(() => {
        wrote("SalesOrder");
        return Promise.resolve("stored");
      }),
    ).resolves.toBe("stored");
    expect(calls).toEqual([["SalesOrder"]]);
    expect(error.mock.calls[0]?.[0]).toEqual({ errorName: "TypeError" });
    expect(JSON.stringify(error.mock.calls)).not.toContain("PO-IN-4807");
  });
});
