import { UnrecoverableError, type Job } from "bullmq";
import { describe, expect, it, vi } from "vitest";
import type { HttpAdapterHost } from "@nestjs/core";
import type { AppConfig } from "../../config/app-config.js";
import type { RedisService } from "../../redis/redis.service.js";
import { DocumentFieldsJob } from "./document-fields.job.js";
import type { DocumentFieldsService } from "./document-fields.service.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";

function jobWith(run = vi.fn(() => Promise.resolve("found"))) {
  const job = new DocumentFieldsJob(
    {} as unknown as AppConfig,
    {} as unknown as RedisService,
    { run } as unknown as DocumentFieldsService,
    {} as unknown as HttpAdapterHost,
  );
  return { job, run };
}

const queued = (name: string, data: unknown) =>
  ({ name, data }) as unknown as Job;

describe("DocumentFieldsJob.handle", () => {
  it("runs the fields of the document and run the job names", async () => {
    const { job, run } = jobWith();
    await job.handle(
      queued("read-fields", { documentId: ID, runNo: 3, traceId: "t-1" }),
    );
    expect(run).toHaveBeenCalledWith(ID, 3, "t-1");
  });

  it("ignores a job of another name, so a read job never runs here", async () => {
    const { job, run } = jobWith();
    await job.handle(
      queued("read-document", { documentId: ID, runNo: 1, traceId: "t" }),
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses a job whose data is not ours, without retrying it", async () => {
    const { job, run } = jobWith();
    await expect(
      job.handle(queued("read-fields", { documentId: "x", runNo: 0 })),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("DocumentFieldsJob.onApplicationBootstrap", () => {
  it("starts no worker while reading is switched off, or where there is no HTTP server", () => {
    for (const [enabled, adapter] of [
      [false, {}],
      [true, undefined],
    ] as const) {
      const job = new DocumentFieldsJob(
        { documents: { read: { enabled } } } as unknown as AppConfig,
        {} as unknown as RedisService,
        {} as unknown as DocumentFieldsService,
        { httpAdapter: adapter } as unknown as HttpAdapterHost,
      );
      const start = vi.spyOn(job, "start").mockImplementation(() => undefined);
      job.onApplicationBootstrap();
      expect(start).not.toHaveBeenCalled();
    }
  });

  it("starts one where reading is on and an HTTP server exists", () => {
    const job = new DocumentFieldsJob(
      { documents: { read: { enabled: true } } } as unknown as AppConfig,
      {} as unknown as RedisService,
      {} as unknown as DocumentFieldsService,
      { httpAdapter: {} } as unknown as HttpAdapterHost,
    );
    const start = vi.spyOn(job, "start").mockImplementation(() => undefined);
    job.onApplicationBootstrap();
    expect(start).toHaveBeenCalledTimes(1);
  });
});
