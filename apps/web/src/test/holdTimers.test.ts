import { afterAll, describe, expect, it } from "vitest";
import { holdTimers } from "./holdTimers";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const own = { start: globalThis.setTimeout, stop: globalThis.clearTimeout };

describe("holdTimers", () => {
  afterAll(() => {
    expect(globalThis.setTimeout).toBe(own.start);
    expect(globalThis.clearTimeout).toBe(own.stop);
  });

  it("keeps back what waits that long until it is let go, and nothing else", async () => {
    const letGo = holdTimers(30);
    const seen: string[] = [];
    setTimeout((what: string) => seen.push(what), 30, "held");
    setTimeout(() => seen.push("another"), 31);
    await pause(60);
    expect(seen).toEqual(["another"]);
    letGo();
    await pause(0);
    expect(seen).toEqual(["another", "held"]);
  });

  it("does nothing before its time when it is let go early", async () => {
    const letGo = holdTimers(30);
    const seen: string[] = [];
    setTimeout(() => seen.push("held"), 30);
    letGo();
    await pause(0);
    expect(seen).toEqual([]);
    await pause(60);
    expect(seen).toEqual(["held"]);
  });

  it("forgets what is called off, before its time and after it", async () => {
    const letGo = holdTimers(30);
    const seen: string[] = [];
    const first = setTimeout(() => seen.push("first"), 30);
    const second = setTimeout(() => seen.push("second"), 30);
    clearTimeout(first);
    await pause(60);
    clearTimeout(second);
    letGo();
    await pause(0);
    expect(seen).toEqual([]);
  });

  it("holds two times at once, each until its own is let go", async () => {
    const letShortGo = holdTimers(20);
    const letLongGo = holdTimers(30);
    const seen: string[] = [];
    setTimeout(() => seen.push("short"), 20);
    setTimeout(() => seen.push("long"), 30);
    clearTimeout(setTimeout(() => seen.push("called off"), 20));
    await pause(60);
    expect(seen).toEqual([]);
    letLongGo();
    await pause(0);
    expect(seen).toEqual(["long"]);
    letShortGo();
    await pause(0);
    expect(seen).toEqual(["long", "short"]);
  });

  it.fails("fails a test in which nothing waited that long", () => {
    holdTimers(30);
  });
});
