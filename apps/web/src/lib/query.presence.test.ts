import { onlineManager, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const MINUTE = 60_000;

const use = () => {
  window.dispatchEvent(new Event("pointermove"));
};

// The page's watch for somebody starts with the module, so with the clock of this test.
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
});

it("asks again and again only while somebody is at the tab, and at once when they are back", async () => {
  const { createQueryClient } = await import("./query");
  const client = createQueryClient();
  client.mount();
  const ask = vi.fn(() => Promise.resolve("an answer"));
  const observer = new QueryObserver(client, {
    queryKey: ["a list"],
    queryFn: ask,
    refetchInterval: MINUTE / 2,
    refetchOnWindowFocus: true,
  });
  const stop = observer.subscribe(() => undefined);
  try {
    await vi.advanceTimersByTimeAsync(29 * MINUTE);
    expect(ask).toHaveBeenCalledTimes(1 + 29 * 2);

    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    ask.mockClear();
    await vi.advanceTimersByTimeAsync(24 * 60 * MINUTE);
    expect(ask).not.toHaveBeenCalled();

    use();
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(ask).toHaveBeenCalledTimes(3);
  } finally {
    stop();
    client.unmount();
    client.clear();
  }
});

it("asks when the network is back only while somebody is at the tab, and otherwise when they are", async () => {
  const { createQueryClient } = await import("./query");
  const client = createQueryClient();
  client.mount();
  const ask = vi.fn(() => Promise.resolve("an answer"));
  const observer = new QueryObserver(client, {
    queryKey: ["a list"],
    queryFn: ask,
    refetchOnWindowFocus: true,
  });
  const stop = observer.subscribe(() => undefined);
  const loseTheNetwork = async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await vi.advanceTimersByTimeAsync(0);
  };
  try {
    await vi.advanceTimersByTimeAsync(MINUTE);
    ask.mockClear();
    await loseTheNetwork();
    expect(ask).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    ask.mockClear();
    await loseTheNetwork();
    expect(ask).not.toHaveBeenCalled();

    use();
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledOnce();
  } finally {
    stop();
    client.unmount();
    client.clear();
  }
});
