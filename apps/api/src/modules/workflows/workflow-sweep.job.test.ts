import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { RunningProcess } from "../../config/running-process.js";
import type { QueueService } from "../../queue/queue.service.js";
import type { RedisService } from "../../redis/redis.service.js";
import type { TaskSweepService } from "./task-sweep.service.js";
import { WorkflowSweepJob } from "./workflow-sweep.job.js";

function jobWith(sweepSeconds: number, runsJobs = true) {
  const sweep = vi.fn(() => Promise.resolve());
  const job = new WorkflowSweepJob(
    { workflows: { sweepSeconds } } as unknown as AppConfig,
    { runsJobs } as unknown as RunningProcess,
    {} as unknown as RedisService,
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

  it("sweeps the tasks for each job", async () => {
    const { job, sweep } = jobWith(60);
    await job.handle();
    expect(sweep).toHaveBeenCalledTimes(1);
  });
});
