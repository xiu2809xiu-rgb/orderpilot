import { describe, expect, it } from "vitest";
import {
  RetryPolicy,
  type Outcome,
  type RetryDecision,
} from "./retry-policy.js";

const options = {
  maxAttempts: 3,
  baseMs: 200,
  capMs: 2000,
  maxRetryAfterMs: 10_000,
};
const now = new Date("2026-12-01T10:00:00.000Z");

function decide(
  outcome: Outcome,
  extra: Partial<{
    attempt: number;
    retryable: boolean;
    remainingMs: number;
    random: number;
  }> = {},
): RetryDecision {
  return new RetryPolicy(options, () => extra.random ?? 0.5).decide({
    attempt: extra.attempt ?? 1,
    outcome,
    retryable: extra.retryable ?? true,
    now,
    remainingMs: extra.remainingMs ?? 60_000,
  });
}

const status = (code: number, retryAfter: string | null = null): Outcome => ({
  kind: "status",
  status: code,
  retryAfter,
});

describe("RetryPolicy: what is retried", () => {
  it("retries a network failure, a timeout and the listed statuses", () => {
    expect(decide({ kind: "network" }).retry).toBe(true);
    expect(decide({ kind: "timeout" }).retry).toBe(true);
    for (const code of [408, 429, 500, 502, 503, 504])
      expect(decide(status(code)).retry, String(code)).toBe(true);
  });

  it("never retries another status", () => {
    for (const code of [200, 301, 302, 400, 401, 403, 404, 409, 422, 501])
      expect(decide(status(code)).retry, String(code)).toBe(false);
  });

  it("does not retry a call that is not retryable, or the last attempt", () => {
    expect(decide({ kind: "timeout" }, { retryable: false }).retry).toBe(false);
    expect(decide({ kind: "timeout" }, { attempt: 3 }).retry).toBe(false);
    expect(decide({ kind: "timeout" }, { attempt: 2 }).retry).toBe(true);
  });
});

describe("RetryPolicy: the delay", () => {
  const delay = (attempt: number, random: number): number => {
    const decision = decide({ kind: "timeout" }, { attempt, random });
    if (!decision.retry) throw new Error("expected a retry");
    return decision.delayMs;
  };

  it("is jittered between zero and the doubling ceiling", () => {
    expect(delay(1, 0)).toBe(0);
    expect(delay(1, 0.5)).toBe(100);
    expect(delay(1, 1)).toBe(200);
    expect(delay(2, 1)).toBe(400);
  });

  it("stops doubling at the cap", () => {
    const wide = new RetryPolicy({ ...options, maxAttempts: 9 }, () => 1);
    const at = (attempt: number): number => {
      const d = wide.decide({
        attempt,
        outcome: { kind: "network" },
        retryable: true,
        now,
        remainingMs: 60_000,
      });
      return d.retry ? d.delayMs : -1;
    };
    expect(at(5)).toBe(2000);
    expect(at(8)).toBe(2000);
  });

  it("gives up when the delay would pass the deadline", () => {
    expect(
      decide({ kind: "timeout" }, { random: 1, remainingMs: 200 }).retry,
    ).toBe(false);
    expect(
      decide({ kind: "timeout" }, { random: 1, remainingMs: 201 }).retry,
    ).toBe(true);
    expect(decide({ kind: "timeout" }, { remainingMs: 0 }).retry).toBe(false);
  });
});

describe("RetryPolicy: Retry-After", () => {
  const wait = (value: string | null, random = 0): number => {
    const decision = decide(status(429, value), { random });
    if (!decision.retry) throw new Error("expected a retry");
    return decision.delayMs;
  };

  it("honours whole seconds when they are longer than the jitter", () => {
    expect(wait("1")).toBe(1000);
    expect(wait("3")).toBe(3000);
  });

  it("keeps the jitter when it is longer than the header", () => {
    expect(wait("0", 1)).toBe(200);
  });

  it("reads an HTTP date against the given moment", () => {
    expect(wait("Tue, 01 Dec 2026 10:00:02 GMT")).toBe(2000);
    expect(wait("Tue, 01 Dec 2026 09:59:00 GMT", 0.5)).toBe(100);
  });

  it("caps what a server may ask for", () => {
    expect(wait("9999")).toBe(10_000);
    expect(wait("Tue, 01 Dec 2026 11:00:00 GMT")).toBe(10_000);
  });

  it("ignores garbage", () => {
    for (const value of ["soon", "-5", "1.5", "12:30", "", "NaN"])
      expect(wait(value, 0.5), value).toBe(100);
  });

  it("does not wait past the deadline for a long Retry-After", () => {
    const decision = decide(status(503, "9"), { remainingMs: 5000 });
    expect(decision.retry).toBe(false);
  });
});
