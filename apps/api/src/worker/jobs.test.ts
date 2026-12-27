import { Logger } from "@nestjs/common";
import type * as BullMq from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { made, redis } from "../../test/support/made-workers.js";
import type { AppConfig } from "../config/app-config.js";
import type { RunningProcess } from "../config/running-process.js";
import { EventDeliveryJob } from "../events/event-delivery.job.js";
import type { EventDeliveryService } from "../events/event-delivery.service.js";
import { DocumentFieldsJob } from "../modules/documents/document-fields.job.js";
import type { DocumentFieldsService } from "../modules/documents/document-fields.service.js";
import type { DocumentSweepService } from "../modules/documents/document-sweep.service.js";
import { DocumentTextJob } from "../modules/documents/document-text.job.js";
import type { DocumentTextService } from "../modules/documents/document-text.service.js";
import { DocumentVisionJob } from "../modules/documents/document-vision.job.js";
import type { DocumentVisionService } from "../modules/documents/document-vision.service.js";
import type { TaskSweepService } from "../modules/workflows/task-sweep.service.js";
import { WorkflowSweepJob } from "../modules/workflows/workflow-sweep.job.js";
import type { QueueConsumer } from "../queue/queue-consumer.js";
import type { QueueService } from "../queue/queue.service.js";

vi.mock("bullmq", async (original) => {
  const { withoutRedis } = await import("../../test/support/made-workers.js");
  return withoutRedis(await original<typeof BullMq>());
});

const config = {
  events: { deliveryEnabled: true },
  documents: { read: { enabled: true }, vision: { concurrency: 4 } },
  workflows: { sweepSeconds: 90 },
} as unknown as AppConfig;
const running = { runsJobs: true } as unknown as RunningProcess;

const upsertJobScheduler = vi.fn(() => Promise.resolve());
const queue = vi.fn(() => ({ upsertJobScheduler }));

const nothing = () => Promise.resolve(0);
const delivery = { deliverDue: nothing, cleanUp: nothing };

/** Every job the worker works through, with its queue and how many it takes at once. */
const jobs: {
  title: string;
  works: string;
  atOnce: number;
  /** Whether its log may hold the error itself, and not only the error's class. */
  quotes: boolean;
  make: () => QueueConsumer;
}[] = [
  {
    title: "EventDeliveryJob",
    works: "events",
    atOnce: 1,
    quotes: false,
    make: () =>
      new EventDeliveryJob(
        config,
        running,
        redis,
        delivery as unknown as EventDeliveryService,
      ),
  },
  {
    title: "DocumentTextJob",
    works: "documents",
    atOnce: 1,
    quotes: true,
    make: () =>
      new DocumentTextJob(
        config,
        running,
        redis,
        {} as unknown as DocumentTextService,
        { sweep: nothing } as unknown as DocumentSweepService,
      ),
  },
  {
    title: "DocumentFieldsJob",
    works: "document-fields",
    atOnce: 1,
    quotes: false,
    make: () =>
      new DocumentFieldsJob(
        config,
        running,
        redis,
        {} as unknown as DocumentFieldsService,
      ),
  },
  {
    title: "DocumentVisionJob",
    works: "document-vision",
    atOnce: 4,
    quotes: false,
    make: () =>
      new DocumentVisionJob(
        config,
        running,
        redis,
        {} as unknown as DocumentVisionService,
      ),
  },
  {
    title: "WorkflowSweepJob",
    works: "workflow-sweep",
    atOnce: 1,
    quotes: true,
    make: () =>
      new WorkflowSweepJob(
        config,
        running,
        redis,
        { queue } as unknown as QueueService,
        {} as unknown as TaskSweepService,
      ),
  },
];

let logged = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  logged = vi.fn();
  vi.spyOn(Logger.prototype, "error").mockImplementation(logged);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  made.length = 0;
});

describe.each(jobs)("$title", ({ works, atOnce, quotes, make }) => {
  it(`works through the queue ${works}, ${String(atOnce)} at a time`, () => {
    make().onApplicationBootstrap();
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      queue: works,
      options: { concurrency: atOnce },
    });
  });

  it(`says that a job failed, ${quotes ? "with the error" : "and only the class of its error, which may quote a document"}`, () => {
    make().start();
    const error = new TypeError("Unit price of line 3: 12.50");
    made[0]?.listeners.get("failed")?.({}, error);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      quotes ? { err: error } : { errorName: "TypeError" },
      expect.stringMatching(/failed/),
    );
  });
});

describe("the plan of the workflow sweep", () => {
  const sweepJob = () => jobs.find((job) => job.works === "workflow-sweep");

  it("is one run for every so many seconds of the configuration", () => {
    sweepJob()?.make().start();
    expect(queue).toHaveBeenCalledExactlyOnceWith("workflow-sweep");
    expect(upsertJobScheduler).toHaveBeenCalledExactlyOnceWith(
      "every-so-often",
      { every: 90_000 },
      { name: "sweep" },
    );
  });

  it("is said to be missing when Redis did not take it, and the process goes on", async () => {
    const error = new Error("Redis is away");
    upsertJobScheduler.mockRejectedValueOnce(error);
    sweepJob()?.make().start();
    await vi.advanceTimersByTimeAsync(0);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      { err: error },
      "The workflow sweep did not start",
    );
  });
});
