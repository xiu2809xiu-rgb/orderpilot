import { UnrecoverableError, type Job } from "bullmq";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { RunningProcess } from "../../config/running-process.js";
import type { RedisService } from "../../redis/redis.service.js";
import { DocumentFieldsJob } from "./document-fields.job.js";
import type { DocumentFieldsService } from "./document-fields.service.js";
import { DocumentVisionJob } from "./document-vision.job.js";
import type { DocumentVisionService } from "./document-vision.service.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";

function configOf(enabled: boolean): AppConfig {
  return {
    documents: { read: { enabled }, vision: { concurrency: 1 } },
  } as unknown as AppConfig;
}
const running = { runsJobs: true } as unknown as RunningProcess;
const redis = {} as unknown as RedisService;

const queued = (name: string, data: unknown) =>
  ({ name, data }) as unknown as Job;

describe.each([
  {
    title: "DocumentFieldsJob",
    name: "read-fields",
    other: "read-document",
    make: (run: () => Promise<string>, enabled: boolean) =>
      new DocumentFieldsJob(configOf(enabled), running, redis, {
        run,
      } as unknown as DocumentFieldsService),
  },
  {
    title: "DocumentVisionJob",
    name: "read-pages",
    other: "read-fields",
    make: (run: () => Promise<string>, enabled: boolean) =>
      new DocumentVisionJob(configOf(enabled), running, redis, {
        run,
      } as unknown as DocumentVisionService),
  },
])("$title", ({ name, other, make }) => {
  it("runs the document and run the job names", async () => {
    const run = vi.fn(() => Promise.resolve("found"));
    await make(run, true).handle(
      queued(name, { documentId: ID, runNo: 3, traceId: "t-1" }),
    );
    expect(run).toHaveBeenCalledExactlyOnceWith(ID, 3, "t-1");
  });

  it("ignores a job of another name, so no other job ever runs here", async () => {
    const run = vi.fn(() => Promise.resolve("found"));
    await make(run, true).handle(
      queued(other, { documentId: ID, runNo: 1, traceId: "t" }),
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses a job whose data is not ours, without retrying it", async () => {
    const run = vi.fn(() => Promise.resolve("found"));
    await expect(
      make(run, true).handle(queued(name, { documentId: "x", runNo: 0 })),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])("reading switched on: %s: starts %i times", (enabled, times) => {
    const job = make(() => Promise.resolve("found"), enabled);
    const start = vi.spyOn(job, "start").mockImplementation(() => undefined);
    job.onApplicationBootstrap();
    expect(start).toHaveBeenCalledTimes(times);
  });
});
