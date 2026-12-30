import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Renewal } from "@/lib/api/client";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { apiClient } from "@/lib/api/instance";
import { isHere } from "@/lib/presence";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { useScheduledRefresh } from "./useScheduledRefresh";

const failed = (
  error: unknown = new NetworkError("no answer", "trace-timer"),
): Renewal => ({ outcome: "failed", error });

/** The server's yes: a new session of a quarter of an hour. */
const renewed = (): Renewal => {
  useSessionStore.getState().setSession(sessionFor("SUPPORT", 900_000));
  return { outcome: "renewed" };
};

const use = () => {
  window.dispatchEvent(new Event("pointermove"));
};

/** The timer of a session that ends in so many seconds. Returns when each renewal was asked for, in seconds. */
function watch(endsInSeconds: number, answer: () => Renewal) {
  useSessionStore
    .getState()
    .setSession(sessionFor("SUPPORT", endsInSeconds * 1000));
  const from = Date.now();
  const times: number[] = [];
  const refresh = vi.spyOn(apiClient, "refresh").mockImplementation(() => {
    times.push((Date.now() - from) / 1000);
    return Promise.resolve(answer());
  });
  const { unmount } = renderHook(() => {
    useScheduledRefresh();
  });
  return { times, refresh, unmount };
}

beforeEach(() => {
  vi.useFakeTimers();
  // Somebody has just opened the page.
  use();
});

afterEach(() => {
  vi.useRealTimers();
  useSessionStore.setState({ status: "booting", session: null });
});

describe("the renewal before a session ends", () => {
  it("is asked for once, a minute before the end", async () => {
    const { times } = watch(900, () => ({ outcome: "renewed" }));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([840]);
  });

  it("is tried again every ten seconds while the token lives, and not after", async () => {
    const { times } = watch(900, () => failed());
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([840, 850, 860, 870, 880, 890]);
  });

  it("stops once it has worked", async () => {
    let tries = 0;
    const { times } = watch(900, () => {
      tries += 1;
      return tries < 3 ? failed() : { outcome: "renewed" };
    });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([840, 850, 860]);
  });

  it("is not tried again after the server's own no", async () => {
    const { times } = watch(900, () => ({ outcome: "ended", error: null }));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([840]);
  });

  it("waits as long as the server asks for", async () => {
    const tooMany = new ApiError(
      "RATE_LIMITED",
      "slow down",
      429,
      "trace-timer",
      [],
      true,
      25,
    );
    const { times } = watch(900, () => failed(tooMany));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([840, 865, 890]);
  });

  it("ends with the shell, also between two tries", async () => {
    const { times, unmount } = watch(900, () => failed());
    await vi.advanceTimersByTimeAsync(845_000);
    unmount();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([840]);
  });

  it("ends with the shell, also while a renewal is on its way", async () => {
    const { refresh, unmount } = watch(900, () => failed());
    let answer: (renewal: Renewal) => void = () => undefined;
    refresh.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(840_000);
    unmount();
    answer(failed());
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("ends with the session, and the page stays under the sign-in dialog", async () => {
    const { times } = watch(900, () => failed());
    await vi.advanceTimersByTimeAsync(845_000);
    useSessionStore.getState().setExpired();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([840]);
    // Said a second time, it changes nothing: the page would go otherwise.
    useSessionStore.getState().setExpired();
    expect(useSessionStore.getState()).toMatchObject({
      status: "expired",
      session: { user: { role: "SUPPORT" } },
    });
  });

  it("starts anew with each renewed session", async () => {
    const { times } = watch(900, renewed);
    await vi.advanceTimersByTimeAsync(1_800_000);
    expect(times).toEqual([840, 1680]);
  });

  it("goes on for as long as somebody uses the page", async () => {
    const { times } = watch(900, renewed);
    for (let passed = 0; passed < 3_600; passed += 600) {
      use();
      await vi.advanceTimersByTimeAsync(600_000);
    }
    expect(times).toEqual([840, 1680, 2520, 3360]);
  });

  it("is left out when nobody has used the page for half an hour", async () => {
    const { times } = watch(900, renewed);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(times).toEqual([840, 1680]);
  });
});

describe("a page that somebody comes back to", () => {
  it("first finds out whether it still belongs to the person who is signed in", async () => {
    // Whether somebody was there, each time that it asked.
    const asked: boolean[] = [];
    vi.spyOn(apiClient, "catchUp").mockImplementation(() => {
      asked.push(isHere());
      return Promise.resolve(true);
    });
    const { unmount } = watch(900, renewed);
    await vi.advanceTimersByTimeAsync(3_600_000);
    use();
    expect(asked).toEqual([true]);
    // Once for each return, and not for all that they do then.
    use();
    expect(asked).toEqual([true]);

    await vi.advanceTimersByTimeAsync(3_600_000);
    unmount();
    use();
    expect(asked).toEqual([true]);
  });
});
