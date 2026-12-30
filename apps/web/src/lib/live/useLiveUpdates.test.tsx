import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api/instance";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { openLine } from "@/test/liveLine";
import { LOOK_MS } from "./regular-look";
import { useLiveUpdates } from "./useLiveUpdates";

// What it does for a page is in LiveUpdates.test.tsx and liveByTheClock.test.tsx.

const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.useFakeTimers();
  useSessionStore.getState().setSession(sessionFor("SUPPORT"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  client.clear();
  useSessionStore.setState({ status: "booting", session: null });
});

/** A line that ends as the browser's own does, when it is given up. */
const opens: typeof apiClient.stream = (_path, { signal }) => {
  const line = openLine();
  signal.addEventListener("abort", () => {
    line.snap(signal.reason);
  });
  return Promise.resolve(line.body);
};
const fails = () => Promise.reject(new Error("no line"));

describe("the live updates, when an open line ends", () => {
  it("look for changes by the clock from then on, and not before", async () => {
    const ask = vi.fn(() => Promise.resolve(["SO-1"]));
    const close = new QueryObserver(client, {
      queryKey: ["/api/v1/orders"],
      queryFn: ask,
    }).subscribe(() => undefined);
    const line = openLine();
    vi.spyOn(apiClient, "stream")
      .mockResolvedValueOnce(line.body)
      .mockImplementation(fails);
    const { unmount } = renderHook(() => useLiveUpdates(), { wrapper });
    await vi.advanceTimersByTimeAsync(LOOK_MS * 2);
    // By the page that opened, and once more because the line did.
    expect(ask).toHaveBeenCalledTimes(2);

    line.end();
    await vi.advanceTimersByTimeAsync(LOOK_MS + 2_000);
    expect(ask).toHaveBeenCalledTimes(3);
    unmount();
    close();
  });
});

describe("the live updates, when the person leaves", () => {
  it.each([
    ["the line is open", opens],
    ["the line does not open", fails],
  ])("leave no clock behind while %s", async (_when, stream) => {
    vi.spyOn(apiClient, "stream").mockImplementation(stream);
    const { unmount } = renderHook(() => useLiveUpdates(), { wrapper });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
