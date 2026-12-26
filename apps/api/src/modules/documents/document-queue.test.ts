import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import { ENQUEUE_LIMIT_MS } from "../../queue/enqueue.js";
import type { QueueService } from "../../queue/queue.service.js";
import { DocumentQueue } from "./document-queue.js";

const ID = "0192b1c8-7a3e-7c11-9a55-3f2d6a0e1b77";

const config = (enabled = true) =>
  ({ documents: { read: { enabled } } }) as unknown as AppConfig;

/** A queue whose add is whatever the test gives it. */
const queues = (add: () => Promise<unknown>) =>
  ({ queue: () => ({ add }) }) as unknown as QueueService;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("DocumentQueue.enqueue with a Redis that does not answer", () => {
  it("gives up after the limit and says the job was not added, so an upload or a retry still answers", async () => {
    const queue = new DocumentQueue(
      queues(() => new Promise(() => undefined)),
      config(),
    );
    let answered: boolean | undefined;
    void queue.enqueue(ID, 1, "trace-1").then((added) => {
      answered = added;
    });
    await vi.advanceTimersByTimeAsync(ENQUEUE_LIMIT_MS - 1);
    expect(answered).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    expect(answered).toBe(false);
  });

  it("does not leave an unhandled rejection when the add fails after the limit", async () => {
    let fail: (reason: Error) => void = () => undefined;
    const queue = new DocumentQueue(
      queues(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      ),
      config(),
    );
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const answered = queue.enqueue(ID, 1, "trace-2");
      await vi.advanceTimersByTimeAsync(ENQUEUE_LIMIT_MS + 1);
      expect(await answered).toBe(false);
      fail(new Error("connection closed"));
      await vi.advanceTimersByTimeAsync(10);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("still answers true at once when the queue takes the job", async () => {
    const queue = new DocumentQueue(
      queues(() => Promise.resolve({})),
      config(),
    );
    expect(await queue.enqueue(ID, 1, "trace-3")).toBe(true);
  });

  it("answers false when the add is refused, and false when reading is switched off", async () => {
    const refused = new DocumentQueue(
      queues(() => Promise.reject(new Error("no"))),
      config(),
    );
    expect(await refused.enqueue(ID, 1, "trace-4")).toBe(false);
    const off = new DocumentQueue(
      queues(() => Promise.resolve({})),
      config(false),
    );
    expect(await off.enqueue(ID, 1, "trace-5")).toBe(false);
  });
});

describe("DocumentQueue.enqueueFields", () => {
  /** A queue service that remembers which queue was asked for, and what was added. */
  function recording() {
    const added: {
      queue: string;
      name: string;
      data: unknown;
      opts: unknown;
    }[] = [];
    const service = {
      queue: (name: string) => ({
        add: (jobName: string, data: unknown, opts: unknown) => {
          added.push({ queue: name, name: jobName, data, opts });
          return Promise.resolve({});
        },
      }),
    } as unknown as QueueService;
    return { added, service };
  }

  it("adds read-fields to the document-fields queue with an id of its own, one attempt, and the three values", async () => {
    const { added, service } = recording();
    const queue = new DocumentQueue(service, config());
    expect(await queue.enqueueFields(ID, 2, "trace-6")).toBe(true);
    expect(added).toEqual([
      {
        queue: "document-fields",
        name: "read-fields",
        data: { documentId: ID, runNo: 2, traceId: "trace-6" },
        opts: { jobId: `${ID}-f2`, attempts: 1 },
      },
    ]);
  });

  it("keeps the read job on its own queue and id", async () => {
    const { added, service } = recording();
    const queue = new DocumentQueue(service, config());
    await queue.enqueue(ID, 2, "trace-7");
    expect(added[0]).toMatchObject({
      queue: "documents",
      name: "read-document",
      opts: { jobId: `${ID}-r2`, attempts: 1 },
    });
  });

  it("gives up after the same limit when Redis does not answer, and adds nothing while reading is off", async () => {
    const stuck = new DocumentQueue(
      queues(() => new Promise(() => undefined)),
      config(),
    );
    let answered: boolean | undefined;
    void stuck.enqueueFields(ID, 1, "trace-8").then((added) => {
      answered = added;
    });
    await vi.advanceTimersByTimeAsync(ENQUEUE_LIMIT_MS + 1);
    expect(answered).toBe(false);
    const { added, service } = recording();
    expect(
      await new DocumentQueue(service, config(false)).enqueueFields(ID, 1, "t"),
    ).toBe(false);
    expect(added).toEqual([]);
  });
});
