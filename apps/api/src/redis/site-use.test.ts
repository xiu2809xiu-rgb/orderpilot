import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RedisService } from "./redis.service.js";
import {
  ANSWER_WITHIN_MS,
  IN_USE_MS,
  NOTE_EVERY_MS,
  SiteUse,
} from "./site-use.js";

function useWith(status = "ready") {
  const client = {
    status,
    set: vi.fn(() => Promise.resolve("OK")),
    exists: vi.fn(() => Promise.resolve(0)),
  };
  const use = new SiteUse({ client } as unknown as RedisService);
  return { client, use };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the note that somebody uses the site", () => {
  it("lasts for a quarter of an hour", () => {
    const { client, use } = useWith();
    use.note();
    expect(client.set).toHaveBeenCalledExactlyOnceWith(
      "orderpilot:in-use",
      "1",
      "PX",
      15 * 60_000,
    );
  });

  it("is written once a minute, however many requests there are", () => {
    const { client, use } = useWith();
    use.note();
    vi.advanceTimersByTime(NOTE_EVERY_MS - 1);
    use.note();
    expect(client.set).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    use.note();
    use.note();
    expect(client.set).toHaveBeenCalledTimes(2);
  });

  it("is renewed long before it runs out", () => {
    expect(NOTE_EVERY_MS).toBeLessThan(IN_USE_MS / 2);
  });

  it("is not written while Redis is away, and is with the first request after that", () => {
    const { client, use } = useWith("reconnecting");
    use.note();
    expect(client.set).not.toHaveBeenCalled();
    client.status = "ready";
    use.note();
    expect(client.set).toHaveBeenCalledTimes(1);
  });

  it("is written again with the next request when Redis did not take it", async () => {
    const { client, use } = useWith();
    client.set.mockRejectedValueOnce(new Error("gone"));
    use.note();
    await vi.advanceTimersByTimeAsync(0);
    use.note();
    expect(client.set).toHaveBeenCalledTimes(2);
  });
});

describe("whether somebody used the site lately", () => {
  it.each([
    [1, true],
    [0, false],
  ])("is what Redis says: %i notes, %s", async (notes, lately) => {
    const { client, use } = useWith();
    client.exists.mockResolvedValue(notes);
    expect(await use.lately()).toBe(lately);
    expect(client.exists).toHaveBeenCalledExactlyOnceWith("orderpilot:in-use");
  });

  it("is taken for true while Redis is away, without asking it", async () => {
    const { client, use } = useWith("connecting");
    expect(await use.lately()).toBe(true);
    expect(client.exists).not.toHaveBeenCalled();
  });

  it("is taken for true when Redis answers with an error", async () => {
    const { client, use } = useWith();
    client.exists.mockRejectedValue(new Error("gone"));
    expect(await use.lately()).toBe(true);
  });

  it("is taken for true when Redis does not answer in time", async () => {
    const { client, use } = useWith();
    client.exists.mockReturnValue(new Promise(() => undefined));
    const lately = use.lately();
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    expect(await lately).toBe(true);
  });
});
