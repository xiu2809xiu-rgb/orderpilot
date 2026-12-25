import { Clock } from "../../../common/clock.js";
import type { ConnectorRuntime } from "../http/connector-runtime.js";

/** A clock a test moves itself, so back-off and expiry take no real time. */
export class FakeClock extends Clock {
  constructor(private at = Date.parse("2026-12-01T10:00:00.000Z")) {
    super();
  }

  now(): Date {
    return new Date(this.at);
  }

  advance(ms: number): void {
    this.at += ms;
  }
}

export interface FakeRuntime extends ConnectorRuntime {
  readonly fake: FakeClock;
  /** Every delay the code asked to sleep, in order. */
  readonly delays: number[];
}

/**
 * A runtime whose sleep records and moves the fake clock instead of waiting,
 * and whose random is fixed. `fetch` is the real one unless a test gives its
 * own, so a loopback stub still sees real requests.
 */
export function fakeRuntime(
  o: { fetch?: typeof fetch; random?: number; clock?: FakeClock } = {},
): FakeRuntime {
  const fake = o.clock ?? new FakeClock();
  const delays: number[] = [];
  return {
    fake,
    delays,
    fetch: o.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    clock: fake,
    sleep: (ms) => {
      delays.push(ms);
      fake.advance(ms);
      return Promise.resolve();
    },
    random: () => o.random ?? 0.5,
  };
}
