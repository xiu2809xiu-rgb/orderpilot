import { describe, expect, it } from "vitest";
import type { AppConfig } from "./app-config.js";
import { RunningProcess, type ProcessKind } from "./running-process.js";

describe("RunningProcess.runsJobs", () => {
  it.each<[ProcessKind, boolean, boolean]>([
    ["worker", true, true],
    ["worker", false, true],
    ["api", true, true],
    ["api", false, false],
    ["script", true, false],
    ["script", false, false],
  ])("%s, with API_RUNS_JOBS %s: %s", (kind, apiRunsJobs, runs) => {
    const config = { apiRunsJobs } as unknown as AppConfig;
    expect(new RunningProcess(kind, config).runsJobs).toBe(runs);
  });
});
