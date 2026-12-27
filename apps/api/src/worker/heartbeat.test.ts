import { existsSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_MAX_AGE_MS,
  beat,
  isFresh,
  keepBeating,
} from "./heartbeat.js";

describe("worker heartbeat", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "op-heartbeat-"));
    file = join(dir, "beat");
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("is not healthy before the first beat", () => {
    expect(isFresh(file)).toBe(false);
  });

  it("is healthy right after a beat", () => {
    beat(file);
    expect(isFresh(file)).toBe(true);
  });

  it("turns unhealthy once the last beat is older than the maximum age", () => {
    beat(file);
    const stale = new Date(Date.now() - HEARTBEAT_MAX_AGE_MS - 5_000);
    utimesSync(file, stale, stale);
    expect(isFresh(file)).toBe(false);
  });

  it("is healthy again after a new beat", () => {
    beat(file);
    const stale = new Date(Date.now() - HEARTBEAT_MAX_AGE_MS - 5_000);
    utimesSync(file, stale, stale);
    beat(file);
    expect(isFresh(file)).toBe(true);
  });

  describe("kept up by Redis", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Whether a beat was made since the last time this was asked. Not by its age: a new file has the real time. */
    function hasBeaten() {
      const beaten = existsSync(file);
      rmSync(file, { force: true });
      return beaten;
    }

    it("beats at once and at every interval, until it is stopped", async () => {
      const stop = keepBeating({ ping: () => Promise.resolve("PONG") }, file);
      await vi.advanceTimersByTimeAsync(0);
      expect(hasBeaten()).toBe(true);
      await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS - 1);
      expect(hasBeaten()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(hasBeaten()).toBe(true);
      stop();
      await vi.advanceTimersByTimeAsync(5 * HEARTBEAT_INTERVAL_MS);
      expect(hasBeaten()).toBe(false);
    });

    it("does not beat while Redis is away, asks it once and not again at every interval, and beats when it is back", async () => {
      const answer = Promise.withResolvers<string>();
      const ping = vi.fn(() => answer.promise);
      const stop = keepBeating({ ping }, file);
      await vi.advanceTimersByTimeAsync(4 * HEARTBEAT_INTERVAL_MS);
      expect(ping).toHaveBeenCalledTimes(1);
      expect(hasBeaten()).toBe(false);
      answer.resolve("PONG");
      await vi.advanceTimersByTimeAsync(0);
      expect(hasBeaten()).toBe(true);
      await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS);
      expect(ping).toHaveBeenCalledTimes(2);
      stop();
    });

    it("goes on after a ping that failed", async () => {
      const ping = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error("closed"))
        .mockResolvedValue("PONG");
      const stop = keepBeating({ ping }, file);
      await vi.advanceTimersByTimeAsync(0);
      expect(hasBeaten()).toBe(false);
      await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS);
      expect(hasBeaten()).toBe(true);
      stop();
    });
  });
});
