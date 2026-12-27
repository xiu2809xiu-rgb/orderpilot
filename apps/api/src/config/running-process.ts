import type { AppConfig } from "./app-config.js";

/** What is running. The same modules boot in all three. */
export type ProcessKind = "api" | "worker" | "script";

/** The process this code runs in, for what must not happen in every one of them. */
export class RunningProcess {
  constructor(
    readonly kind: ProcessKind,
    private readonly config: AppConfig,
  ) {}

  /**
   * Whether this process works through the queues. The worker always does. The
   * API does too, unless it is told that a worker is there, so `pnpm dev` needs
   * no second process. A script never does: the seed must not send reminders.
   */
  get runsJobs(): boolean {
    if (this.kind === "api") return this.config.apiRunsJobs;
    return this.kind === "worker";
  }
}
