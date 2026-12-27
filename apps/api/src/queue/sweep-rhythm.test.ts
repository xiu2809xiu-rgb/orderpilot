import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SweepRhythm } from "./sweep-rhythm.js";

const MINUTE = 60_000;

/** A sweep that is asked every minute, as the consumers and the queue do it. */
function asked(inUse: () => boolean, sweep = vi.fn(() => Promise.resolve())) {
  const lately = vi.fn(() => Promise.resolve(inUse()));
  const rhythm = new SweepRhythm({ lately });
  const looks: string[] = [];
  const ask = () =>
    rhythm
      .look(() => {
        looks.push(new Date().toISOString().slice(11, 16));
        return sweep();
      })
      .catch(() => undefined);
  async function minutes(count: number) {
    for (let minute = 0; minute < count; minute += 1) {
      await ask();
      await vi.advanceTimersByTimeAsync(MINUTE);
    }
  }
  return { rhythm, lately, looks, minutes };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2026-12-27T01:17:00Z");
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the rhythm of a sweep", () => {
  it("looks each time it is asked while somebody uses the site", async () => {
    const { looks, minutes } = asked(() => true);
    await minutes(5);
    expect(looks).toEqual(["01:17", "01:18", "01:19", "01:20", "01:21"]);
  });

  it("looks at the start, and then once an hour, at the full hour, while nobody does", async () => {
    const { looks, minutes } = asked(() => false);
    await minutes(4 * 60);
    expect(looks).toEqual(["01:17", "02:00", "03:00", "04:00", "05:00"]);
  });

  it("looks again within a minute once somebody is back, and rests when they have gone", async () => {
    let inUse = false;
    const { looks, minutes } = asked(() => inUse);
    await minutes(10);
    inUse = true;
    await minutes(3);
    inUse = false;
    await minutes(20);
    expect(looks).toEqual(["01:17", "01:27", "01:28", "01:29"]);
  });

  it("tries a look that failed again, three times in an hour and no more", async () => {
    const away = vi.fn(() => Promise.reject(new Error("away")));
    const { looks, minutes } = asked(() => false, away);
    await minutes(60);
    expect(looks).toEqual([
      ...["01:17", "01:18", "01:19"],
      ...["02:00", "02:01", "02:02"],
    ]);
  });

  it("rests as soon as a try has worked", async () => {
    const sweep = vi
      .fn(() => Promise.resolve())
      .mockRejectedValueOnce(new Error("away"));
    const { looks, minutes } = asked(() => false, sweep);
    await minutes(10);
    expect(looks).toEqual(["01:17", "01:18"]);
  });

  it("goes on failing every minute while somebody uses the site, as it always did", async () => {
    const away = vi.fn(() => Promise.reject(new Error("away")));
    const { looks, minutes } = asked(() => true, away);
    await minutes(6);
    expect(looks).toHaveLength(6);
  });

  it("hands on the error of a look, so that the one who asked can say so", async () => {
    const { rhythm } = asked(() => false);
    const error = new Error("away");
    await expect(rhythm.look(() => Promise.reject(error))).rejects.toBe(error);
  });
});
