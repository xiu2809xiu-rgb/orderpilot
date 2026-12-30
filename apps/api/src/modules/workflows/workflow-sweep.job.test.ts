import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { RunningProcess } from "../../config/running-process.js";
import type { QueueService } from "../../queue/queue.service.js";
import type { RedisService } from "../../redis/redis.service.js";
import type { TaskSweepService } from "./task-sweep.service.js";
import { WorkflowSweepJob } from "./workflow-sweep.job.js";

function jobWith(sweepSeconds: number, runsJobs = true, notes = 1) {
  const sweep = vi.fn(() => Promise.resolve());
  const job = new WorkflowSweepJob(
    { workflows: { sweepSeconds } } as unknown as AppConfig,
    { runsJobs } as unknown as RunningProcess,
    {
      client: { status: "ready", exists: () => Promise.resolve(notes) },
    } as unknown as RedisService,
    {} as unknown as QueueService,
    { sweep } as unknown as TaskSweepService,
  );
  const start = vi.spyOn(job, "start").mockImplementation(() => undefined);
  return { job, start, sweep };
}

describe("WorkflowSweepJob", () => {
  it.each([
    ["in a process that runs the jobs", 60, true, 1],
    ["in the seed, or in an API beside a worker", 60, false, 0],
    ["switched off with 0 seconds", 0, true, 0],
  ])("%s", (_where, seconds, runsJobs, times) => {
    const { job, start } = jobWith(seconds, runsJobs);
    job.onApplicationBootstrap();
    expect(start).toHaveBeenCalledTimes(times);
  });

  describe("a run that the queue brings", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime("2026-12-27T01:17:00Z");
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("sweeps the tasks each time while somebody uses the site", async () => {
      const { job, sweep } = jobWith(60);
      await job.handle();
      await job.handle();
      expect(sweep).toHaveBeenCalledTimes(2);
    });

    it("leaves them alone while nobody does, but for the first one of an hour", async () => {
      const { job, sweep } = jobWith(60, true, 0);
      await job.handle();
      await job.handle();
      expect(sweep).toHaveBeenCalledTimes(1);
      vi.setSystemTime("2026-12-27T02:00:00Z");
      await job.handle();
      await job.handle();
      expect(sweep).toHaveBeenCalledTimes(2);
    });

    it("fails with its sweep, and the next try of the queue sweeps again", async () => {
      const { job, sweep } = jobWith(60, true, 0);
      const error = new Error("One notice could not be sent");
      sweep.mockRejectedValueOnce(error);
      await expect(job.handle()).rejects.toBe(error);
      await job.handle();
      expect(sweep).toHaveBeenCalledTimes(2);
    });
  });
});
