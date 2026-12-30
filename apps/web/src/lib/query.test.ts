import {
  notifyManager,
  onlineManager,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getOrdersListQueryKey,
  getOrdersOneQueryKey,
} from "@/lib/api/generated/endpoints/orders/orders";
import { ApiError } from "./api/errors";
import { REST_AFTER_MS } from "./presence";
import { createQueryClient, forgetShown } from "./query";

function clientForTest(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe("a request that fails", () => {
  it.each([
    [3, "the server is away", new ApiError("INTERNAL_ERROR", "", 503, "t")],
    [3, "no answer came", new TypeError("Failed to fetch")],
    [1, "the server said no", new ApiError("FORBIDDEN", "", 403, "t")],
  ])("is sent %i times in all when %s", async (times, _why, error) => {
    const ask = vi.fn(() => Promise.reject(error));
    const asked = createQueryClient().query({
      queryKey: ["anything"],
      queryFn: ask,
      retryDelay: 0,
    });
    await expect(asked).rejects.toBe(error);
    expect(ask).toHaveBeenCalledTimes(times);
  });
});

describe("back on the network", () => {
  /** A page shows the three, and the network goes away and comes back: what is asked for then. */
  async function comeBack(): Promise<string[]> {
    const client = createQueryClient();
    client.mount();
    const asked: string[] = [];
    const stops = (
      [
        ["the list", getOrdersListQueryKey()],
        ["the order on screen", getOrdersOneQueryKey("SO-1")],
        ["what is not live", ["auth", "options"]],
      ] as const
    ).map(([what, queryKey]) => {
      client.setQueryData(queryKey, "before", { updatedAt: 1 });
      return new QueryObserver(client, {
        queryKey,
        refetchOnMount: false,
        queryFn: () => {
          asked.push(what);
          return Promise.resolve("after");
        },
      }).subscribe(() => undefined);
    });

    onlineManager.setOnline(false);
    onlineManager.setOnline(true);

    await vi.advanceTimersByTimeAsync(1_000);
    stops.forEach((stop) => {
      stop();
    });
    client.unmount();
    return asked;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    // Somebody is at the page.
    window.dispatchEvent(new Event("pointermove"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks again for what is not live, and leaves the rest to the live updates", async () => {
    expect(await comeBack()).toEqual(["what is not live"]);
  });

  it("asks for nothing while nobody is there", async () => {
    vi.setSystemTime(Date.now() + REST_AFTER_MS);
    expect(await comeBack()).toEqual([]);
  });
});

describe("forgetting what the earlier person was shown", () => {
  it("asks again for what is on screen, so the old role's list does not stay", async () => {
    const client = clientForTest();
    let who = "Priya";
    const observer = new QueryObserver(client, {
      queryKey: ["tasks"],
      queryFn: () => Promise.resolve(`${who}'s tasks`),
    });
    const stop = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().data).toBe("Priya's tasks");
    });

    who = "Grace";
    forgetShown(client);

    await vi.waitFor(() => {
      expect(observer.getCurrentResult().data).toBe("Grace's tasks");
    });
    stop();
  });

  it("holds nothing of the earlier person the moment it returns", async () => {
    const client = clientForTest();
    const observer = new QueryObserver(client, {
      queryKey: ["tasks"],
      queryFn: () => Promise.resolve("Priya's tasks"),
    });
    const stop = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().data).toBe("Priya's tasks");
    });
    client.setQueryData(["orders"], "Priya's orders");

    forgetShown(client);

    // No await: a render that follows at once must find nothing.
    expect(observer.getCurrentResult().data).toBeUndefined();
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((query) => query.state.data === undefined),
    ).toBe(true);
    stop();
  });

  it("tells a page that is watching in the same task, so it changes with the name drawn next to it", async () => {
    const client = clientForTest();
    const observer = new QueryObserver(client, {
      queryKey: ["tasks"],
      queryFn: () => Promise.resolve("Priya's tasks"),
    });
    const seen: unknown[] = [];
    // As useQuery listens: through the notify manager, which is what schedules.
    const stop = observer.subscribe(
      notifyManager.batchCalls((result) => {
        seen.push(result.data);
      }),
    );
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().data).toBe("Priya's tasks");
    });
    seen.length = 0;

    forgetShown(client);

    // No await: a later task would let the new name be drawn over the old rows.
    expect(seen).toContain(undefined);
    stop();
  });

  it("goes back to telling pages in a later task afterwards", async () => {
    const client = clientForTest();
    forgetShown(client);
    const observer = new QueryObserver(client, {
      queryKey: ["later"],
      queryFn: () => Promise.resolve("answer"),
    });
    const seen: unknown[] = [];
    // As useQuery listens: through the notify manager, which is what schedules.
    const stop = observer.subscribe(
      notifyManager.batchCalls((result) => {
        seen.push(result.data);
      }),
    );
    // Subscribing starts the fetch; its first notification must not be in this task.
    expect(seen).toEqual([]);
    await vi.waitFor(() => {
      expect(seen).toContain("answer");
    });
    stop();
  });

  it("drops what was only cached for the old role", () => {
    const client = clientForTest();
    client.setQueryData(["orders"], "Priya's orders");
    forgetShown(client);
    expect(client.getQueryData(["orders"])).toBeUndefined();
  });

  it("does not let an answer that was on its way as the old role arrive afterwards", async () => {
    const client = clientForTest();
    let answer: (value: string) => void = () => undefined;
    const observer = new QueryObserver(client, {
      queryKey: ["reminders"],
      queryFn: () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
    });
    const stop = observer.subscribe(() => undefined);
    const oldAnswer = answer;

    forgetShown(client);
    oldAnswer("Priya's reminders");
    answer("Grace's reminders");

    await vi.waitFor(() => {
      expect(observer.getCurrentResult().data).toBe("Grace's reminders");
    });
    stop();
  });
});
