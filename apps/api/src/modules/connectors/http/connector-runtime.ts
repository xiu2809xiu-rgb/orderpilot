import { SystemClock, type Clock } from "../../../common/clock.js";

/**
 * Everything the HTTP layer takes from the outside world, so a test can hand
 * in a fake fetch, a clock it moves itself, a sleep that only records, and a
 * random source it fixes. `Clock` has `now()` only, so sleep and random sit
 * beside it.
 */
export interface ConnectorRuntime {
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  sleep(ms: number): Promise<void>;
  random(): number;
}

export const systemRuntime: ConnectorRuntime = {
  fetch: (input, init) => globalThis.fetch(input, init),
  clock: new SystemClock(),
  sleep: (ms) =>
    new Promise<void>((done) => {
      setTimeout(done, ms);
    }),
  random: () => Math.random(),
};

/**
 * At most `limit` tasks at once. The limit only goes down: after a 429 the
 * rest of the operation runs one request at a time.
 */
export class ConcurrencyGate {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private limit: number) {}

  reduceToOne(): void {
    this.limit = 1;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    while (this.active >= this.limit) {
      await new Promise<void>((wake) => this.waiting.push(wake));
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }
}

/** Tighter limits for an operation that must stay cheap, such as a health probe. */
export interface OperationLimits {
  readonly maxAttempts?: number;
  readonly attemptTimeoutMs?: number;
}

/** The shared limits of ONE `read()`: its deadline over all pages and retries, and its concurrency. */
export class OperationBudget {
  private readonly startedAt: number;
  readonly gate = new ConcurrencyGate(3);

  constructor(
    private readonly runtime: ConnectorRuntime,
    private readonly totalMs: number,
    readonly limits: OperationLimits = {},
  ) {
    this.startedAt = runtime.clock.now().getTime();
  }

  remainingMs(): number {
    return this.totalMs - (this.runtime.clock.now().getTime() - this.startedAt);
  }
}
