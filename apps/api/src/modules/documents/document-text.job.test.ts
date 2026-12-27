import { UnrecoverableError, type Job } from "bullmq";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { RunningProcess } from "../../config/running-process.js";
import type { RedisService } from "../../redis/redis.service.js";
import type { DocumentSweepService } from "./document-sweep.service.js";
import { DocumentTextJob } from "./document-text.job.js";
import type { DocumentTextService } from "./document-text.service.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";

function jobWith(enabled = true) {
  const run = vi.fn(() => Promise.resolve("read"));
  const sweep = vi.fn(() => Promise.resolve({}));
  const job = new DocumentTextJob(
    { documents: { read: { enabled } } } as unknown as AppConfig,
    { runsJobs: true } as unknown as RunningProcess,
    {} as unknown as RedisService,
    { run } as unknown as DocumentTextService,
    { sweep } as unknown as DocumentSweepService,
  );
  return { job, run, sweep };
}

const queued = (name: string, data: unknown) =>
  ({ name, data }) as unknown as Job;

describe("DocumentTextJob", () => {
  it("reads the document and run the job names", async () => {
    const { job, run } = jobWith();
    await job.handle(
      queued("read-document", { documentId: ID, runNo: 2, traceId: "t-1" }),
    );
    expect(run).toHaveBeenCalledExactlyOnceWith(ID, 2, "t-1");
  });

  it("ignores a job of another name, and refuses data that is not ours without another try", async () => {
    const { job, run } = jobWith();
    await job.handle(
      queued("read-fields", { documentId: ID, runNo: 1, traceId: "t" }),
    );
    await expect(
      job.handle(queued("read-document", { documentId: "x", runNo: 0 })),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(run).not.toHaveBeenCalled();
  });

  it("sweeps the documents", async () => {
    const { job, sweep } = jobWith();
    job.sweepOnce();
    await vi.waitFor(() => {
      expect(sweep).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    [true, 1],
    [false, 0],
  ])("reading switched on: %s: starts %i times", (enabled, times) => {
    const { job } = jobWith(enabled);
    const start = vi.spyOn(job, "start").mockImplementation(() => undefined);
    job.onApplicationBootstrap();
    expect(start).toHaveBeenCalledTimes(times);
  });
});
