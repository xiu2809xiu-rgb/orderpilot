import type { LiveList } from "@orderpilot/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContext } from "../auth/auth-context.js";
import { GATHER_MS, LiveStream, SIGN_OF_LIFE_MS } from "./live-stream.js";

const NOW = new Date("2026-12-27T02:00:00.000Z");
const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(options: { unread?: number; minutes?: number } = {}) {
  const written: string[] = [];
  const answer = {
    writableLength: 0,
    write: vi.fn((text: string) => written.push(text)),
    end: vi.fn(),
    destroy: vi.fn(),
  };
  const onEnd = vi.fn();
  const auth: AuthContext = {
    user: {
      id: "0198f2c8-0000-7000-8000-0000000000aa",
      email: "support@example.test",
      displayName: "Sample Support",
      role: "SUPPORT",
    },
    demo: true,
    sessionId: "0198f2c8-0000-7000-8000-0000000000bb",
    expiresAt: new Date(NOW.getTime() + (options.minutes ?? 15) * MINUTE),
  };
  const stream = new LiveStream(auth, answer, onEnd);
  const start = (...lists: LiveList[]) => {
    stream.start(new Set(lists), new Date());
  };
  /** The lists of every message so far. */
  const messages = () =>
    written
      .filter((text) => text.startsWith("data: "))
      .map((text) => JSON.parse(text.slice(6)) as { lists: LiveList[] })
      .map(({ lists }) => lists);
  return { stream, start, answer, written, messages, onEnd };
}

describe("LiveStream", () => {
  it("says at once that it is open, so nothing on the way waits for a first message", () => {
    const { start, written } = setup();
    start("orders");
    expect(written).toEqual([": open\n\n"]);
  });

  it("names the lists of a burst in one message, a moment after the first change", () => {
    const { stream, start, messages, written } = setup();
    start("orders", "documents");
    stream.tell(["documents"]);
    vi.advanceTimersByTime(GATHER_MS - 1);
    stream.tell(["orders", "documents"]);
    expect(messages()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(messages()).toEqual([["documents", "orders"]]);
    // One event, ended by the empty line the format asks for.
    expect(written.at(-1)).toBe('data: {"lists":["documents","orders"]}\n\n');
    // And the next change starts a message of its own.
    stream.tell(["orders"]);
    vi.advanceTimersByTime(GATHER_MS);
    expect(messages()).toEqual([["documents", "orders"], ["orders"]]);
  });

  it("names no list the person may not read, and says nothing when only such lists changed", () => {
    const { stream, start, messages, written } = setup();
    start("orders");
    stream.tell(["users", "orders"]);
    vi.advanceTimersByTime(GATHER_MS);
    stream.tell(["users"]);
    vi.advanceTimersByTime(GATHER_MS);
    expect(messages()).toEqual([["orders"]]);
    expect(written.join("")).not.toContain("users");
  });

  it("keeps what changed before it started, and tells it then", () => {
    const { stream, start, messages, written } = setup();
    stream.tell(["orders", "users"]);
    vi.advanceTimersByTime(GATHER_MS);
    expect(written).toEqual([]);
    start("orders");
    vi.advanceTimersByTime(GATHER_MS);
    expect(messages()).toEqual([["orders"]]);
  });

  it("gives a sign of life before nginx gives up on a silent answer", () => {
    const { start, written } = setup();
    start("orders");
    vi.advanceTimersByTime(MINUTE);
    const signs = written.slice(1);
    expect(signs).toEqual([": still here\n\n", ": still here\n\n"]);
    expect(SIGN_OF_LIFE_MS * 2).toBeLessThan(MINUTE);
  });

  it("ends with the access token it was opened with, and not before", () => {
    const { start, answer, onEnd } = setup({ minutes: 15 });
    start("orders");
    vi.advanceTimersByTime(15 * MINUTE - 1);
    expect(answer.end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(answer.end).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("keeps a page that is behind, and lets go of one that has stopped reading, without waiting for it", () => {
    const { stream, start, answer, onEnd } = setup();
    const change = () => {
      stream.tell(["orders"]);
      vi.advanceTimersByTime(GATHER_MS);
    };
    start("orders");
    // In numbers of its own: a test that asks the constant passes with any limit.
    answer.writableLength = 60_000;
    change();
    expect(answer.write).toHaveBeenCalledTimes(2);

    answer.writableLength = 70_000;
    change();
    expect(answer.destroy).toHaveBeenCalledOnce();
    expect(answer.end).not.toHaveBeenCalled();
    expect(answer.write).toHaveBeenCalledTimes(2);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("says nothing after it has ended, and ends once", () => {
    const { stream, start, answer, written, onEnd } = setup();
    start("orders");
    stream.tell(["orders"]);
    stream.end();
    stream.end();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20 * MINUTE);
    expect(written).toEqual([": open\n\n"]);
    expect(answer.end).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("does not listen after it has ended", () => {
    const { stream, start, written } = setup();
    start("orders");
    vi.advanceTimersByTime(GATHER_MS);
    stream.end();
    stream.tell(["orders"]);
    vi.advanceTimersByTime(GATHER_MS);
    expect(written).toEqual([": open\n\n"]);
  });

  it("leaves the answer alone when it ends before it started: the refusal still has to be written", () => {
    const { stream, answer, onEnd } = setup();
    stream.end();
    expect(answer.end).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("closes the answer when it was ended while the page was being let in", () => {
    const { stream, start, answer, written } = setup();
    stream.end();
    start("orders");
    expect(answer.end).toHaveBeenCalledOnce();
    expect(written).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
