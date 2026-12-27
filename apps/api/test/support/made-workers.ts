import type * as BullMq from "bullmq";
import type { Job } from "bullmq";
import { vi } from "vitest";
import type { RedisService } from "../../src/redis/redis.service.js";

type Listener = (...told: unknown[]) => void;

export interface MadeWorker {
  readonly queue: string;
  readonly work: (job: Job) => Promise<void>;
  readonly options: Record<string, unknown>;
  readonly listeners: Map<string, Listener>;
  close: () => Promise<void>;
}

/** The workers that the consumers of a test have started, in that order. Empty it after each test. */
export const made: MadeWorker[] = [];

/** Whether somebody uses the site, as Redis says it. Put it back to true after a test. */
export const site = { inUse: true };

/** The connection every consumer gets from `redis`. */
export const connection = { on: vi.fn(), disconnect: vi.fn() };
export const redis = {
  client: {
    status: "ready",
    duplicate: () => connection,
    exists: () => Promise.resolve(site.inUse ? 1 : 0),
  },
} as unknown as RedisService;

/**
 * BullMQ with a worker that only remembers what it was given, for `vi.mock`.
 * These tests are about when a consumer works, not about the queue.
 */
export function withoutRedis(original: typeof BullMq): typeof BullMq {
  class Remembering implements MadeWorker {
    readonly listeners = new Map<string, Listener>();
    close = vi.fn(() => Promise.resolve());

    constructor(
      readonly queue: string,
      readonly work: (job: Job) => Promise<void>,
      readonly options: Record<string, unknown>,
    ) {
      made.push(this);
    }

    on(name: string, listener: Listener): void {
      this.listeners.set(name, listener);
    }
  }
  return {
    ...original,
    Worker: Remembering as unknown as typeof original.Worker,
  };
}
