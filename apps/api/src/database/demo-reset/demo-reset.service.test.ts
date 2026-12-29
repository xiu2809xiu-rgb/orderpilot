import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditEventRepository } from "../../audit/audit-event.repository.js";
import type { AuditService } from "../../audit/audit.service.js";
import type { AppConfig } from "../../config/app-config.js";
import type { RedisService } from "../../redis/redis.service.js";
import type { Database } from "../database.js";
import type { DemoResetRepository } from "./demo-reset.repository.js";
import { DemoReset, DemoResetRefused } from "./demo-reset.service.js";

const FILES = ["documents/a.pdf", "documents/b.pdf", "profile-pictures/c.jpg"];

/** The reset with stand-ins that write down the order in which they are called. */
function resetWith(
  options: {
    appEnv?: string;
    seeded?: boolean;
    files?: string[];
    flush?: () => Promise<string>;
    deleteFile?: (key: string) => Promise<void>;
    seed?: () => Promise<void>;
  } = {},
) {
  const steps: string[] = [];
  const note = (step: string) => {
    steps.push(step);
    return Promise.resolve();
  };
  const record = vi.fn(() => note("event"));
  const deleteFile = vi.fn(
    options.deleteFile ?? ((key: string) => note(`delete ${key}`)),
  );
  const flushdb = vi.fn(
    options.flush ?? (() => note("redis").then(() => "OK")),
  );
  const limits: (number | undefined)[] = [];
  const reset = new DemoReset(
    {
      appEnv: options.appEnv ?? "demo",
      demoMode: true,
      dataOrigin: "synthetic",
    } as unknown as AppConfig,
    {
      waitBriefly: () => note("wait briefly"),
      accountEmails: () => Promise.resolve([]),
      fileKeys: () => Promise.resolve(options.files ?? FILES),
      counts: () =>
        Promise.resolve({ orders: 1, documents: 2, auditEvents: 3 }),
      empty: () => note("empty"),
    } as unknown as DemoResetRepository,
    {
      existsByAction: () => Promise.resolve(options.seeded ?? true),
    } as unknown as AuditEventRepository,
    { record } as unknown as AuditService,
    {
      transaction: async (
        work: () => Promise<unknown>,
        { timeoutMs }: { timeoutMs?: number } = {},
      ) => {
        limits.push(timeoutMs);
        const answer = await work();
        steps.push("commit");
        return answer;
      },
    } as unknown as Database,
    { client: { flushdb } } as unknown as RedisService,
    { delete: deleteFile },
    options.seed ?? (() => note("seed")),
  );
  return { reset, steps, limits, record, deleteFile, flushdb };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("putting the demo back to its sample data (#731)", () => {
  it("empties, seeds and writes the event in one transaction, and only then lets go of the rest", async () => {
    const { reset, steps, record } = resetWith();
    await expect(reset.run("db-2026-12-29.dump")).resolves.toEqual({
      removed: { orders: 1, documents: 2, auditEvents: 3 },
      filesDeleted: 3,
      filesLeft: 0,
      redisEmptied: true,
    });
    expect(steps).toEqual([
      "wait briefly",
      "empty",
      "seed",
      "event",
      "commit",
      "redis",
      ...FILES.map((key) => `delete ${key}`),
    ]);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: { kind: "system", name: "demo reset" },
        action: "demo.reset",
        changes: {
          backup: "db-2026-12-29.dump",
          orders: 1,
          documents: 2,
          auditEvents: 3,
        },
      }),
    );
  });

  it("gives the transaction minutes: Prisma ends one after five seconds, and a far database takes longer", async () => {
    const { reset, limits } = resetWith();
    await reset.run("db-2026-12-29.dump");
    expect(limits).toEqual([300_000]);
  });

  it.each([
    ["the settings of another server", { appEnv: "production" }, "APP_ENV"],
    ["a database that is not the demo's", { seeded: false }, "The seed"],
  ])("touches nothing with %s", async (_what, options, word) => {
    const { reset, steps, deleteFile, flushdb } = resetWith(options);
    expect(await reset.refusal()).toContain(word);
    await expect(reset.run("db-2026-12-29.dump")).rejects.toThrow(
      DemoResetRefused,
    );
    expect(steps).toEqual(["wait briefly"]);
    expect(deleteFile).not.toHaveBeenCalled();
    expect(flushdb).not.toHaveBeenCalled();
  });

  it("keeps the files and the jobs when the seed fails", async () => {
    const { reset, steps, deleteFile, flushdb } = resetWith({
      seed: () => Promise.reject(new Error("no seed")),
    });
    await expect(reset.run("db-2026-12-29.dump")).rejects.toThrow("no seed");
    expect(steps).not.toContain("commit");
    expect(deleteFile).not.toHaveBeenCalled();
    expect(flushdb).not.toHaveBeenCalled();
  });

  it("tries a file a second time, and says how many stayed", async () => {
    const once = new Set<string>();
    const { reset, deleteFile } = resetWith({
      deleteFile: async (key) => {
        // A store answers later, never at once.
        await new Promise((resolve) => setImmediate(resolve));
        if (key.endsWith("a.pdf")) throw new Error("down");
        if (key.endsWith("b.pdf") && !once.has(key)) {
          once.add(key);
          throw new Error("a hiccup");
        }
      },
    });
    await expect(reset.run("db-2026-12-29.dump")).resolves.toMatchObject({
      filesDeleted: 2,
      filesLeft: 1,
    });
    expect(deleteFile).toHaveBeenCalledTimes(5);
  });

  it("deletes every file when there are more than it takes at a time", async () => {
    const files = Array.from(
      { length: 23 },
      (_, n) => `documents/${String(n)}`,
    );
    const { reset, deleteFile } = resetWith({ files });
    await expect(reset.run("db-2026-12-29.dump")).resolves.toMatchObject({
      filesDeleted: 23,
      filesLeft: 0,
    });
    expect(new Set(deleteFile.mock.calls.map(([key]) => key)).size).toBe(23);
  });

  it("goes on without a Redis that refuses", async () => {
    const { reset } = resetWith({
      flush: () => Promise.reject(new Error("no")),
    });
    await expect(reset.run("db-2026-12-29.dump")).resolves.toMatchObject({
      redisEmptied: false,
      filesDeleted: 3,
    });
  });

  it("waits ten seconds for a Redis that never answers, and goes on", async () => {
    vi.useFakeTimers();
    const { reset, deleteFile } = resetWith({
      flush: () => new Promise(() => undefined),
    });
    const running = reset.run("db-2026-12-29.dump");
    await vi.advanceTimersByTimeAsync(9_900);
    expect(deleteFile).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await expect(running).resolves.toMatchObject({
      redisEmptied: false,
      filesDeleted: 3,
    });
  });
});
