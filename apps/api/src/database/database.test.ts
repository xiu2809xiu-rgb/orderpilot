import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Database } from "./database.js";
import type { PrismaService } from "./prisma.service.js";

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
  const database = new Database({ client: shared } as unknown as PrismaService);
  const step = (name: string) => () => {
    steps.push(name);
    return Promise.resolve();
  };
  return { database, steps, step };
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
