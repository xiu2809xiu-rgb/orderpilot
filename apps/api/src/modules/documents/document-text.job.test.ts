import { describe, expect, it, vi } from "vitest";
import type { HttpAdapterHost } from "@nestjs/core";
import type { AppConfig } from "../../config/app-config.js";
import type { RedisService } from "../../redis/redis.service.js";
import { DocumentTextJob } from "./document-text.job.js";
import type { DocumentSweepService } from "./document-sweep.service.js";
import type { DocumentTextService } from "./document-text.service.js";

function jobWith(sweep: () => Promise<unknown>) {
  return new DocumentTextJob(
    {} as unknown as AppConfig,
    {} as unknown as RedisService,
    {} as unknown as DocumentTextService,
    { sweep } as unknown as DocumentSweepService,
    {} as unknown as HttpAdapterHost,
  );
}

describe("DocumentTextJob.sweepOnce", () => {
  it("does not start a second sweep while the first is still running, and starts one again after it ends", async () => {
    let finish: () => void = () => undefined;
    const sweep = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const job = jobWith(sweep);
    job.sweepOnce();
    job.sweepOnce();
    job.sweepOnce();
    expect(sweep).toHaveBeenCalledTimes(1);
    finish();
    await vi.waitFor(() => {
      job.sweepOnce();
      expect(sweep).toHaveBeenCalledTimes(2);
    });
  });

  it("starts the next sweep after one that failed", async () => {
    const sweep = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error("redis"))
      .mockResolvedValue({});
    const job = jobWith(sweep);
    job.sweepOnce();
    await vi.waitFor(() => {
      job.sweepOnce();
      expect(sweep).toHaveBeenCalledTimes(2);
    });
  });
});
