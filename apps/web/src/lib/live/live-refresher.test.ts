import {
  hashKey,
  QueryClient,
  QueryObserver,
  type QueryFunctionContext,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { registerDirtyForm } from "@/lib/dirty-forms";
import { must } from "@/test/must";
import { HeldChanges } from "./held-changes";
import type { LiveMeta } from "./live-queries";
import {
  FIRST_MS,
  JUST_OPENED_MS,
  LiveRefresher,
  LOOK_AGAIN_MS,
  NEXT_ROUND_MS,
  ROUNDS_AT_ONCE,
  SPREAD_MS,
} from "./live-refresher";

const LIST = ["/api/v1/orders"];
const RECORD = ["/api/v1/orders/SO-1"];
const COUNT = ["list-count", "/orders"];
const COUNT_META: LiveMeta = { address: "/orders", whenChanged: "at once" };

let client: QueryClient;
let held: HeldChanges;
let refresher: LiveRefresher;
let working = false;
/** Whether it is known who is signed in. */
const catchUp = vi.fn<() => Promise<boolean>>();

/** A page that shows a query: what it asks, what it shows, and every state it went through. */
function page(
  queryKey: readonly unknown[],
  first: unknown,
  options: { meta?: LiveMeta; refetchInterval?: number } = {},
) {
  const says = (answer: unknown) => () =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  const ask = vi.fn<(given: QueryFunctionContext) => Promise<unknown>>(
    says(first),
  );
  const observer = new QueryObserver(client, {
    queryKey,
    queryFn: ask,
    retry: false,
    ...options,
  });
  const states: { data: unknown; isFetching: boolean; isError: boolean }[] = [];
  const stop = observer.subscribe(({ data, isFetching, isError }) => {
    states.push({ data, isFetching, isError });
  });
  return {
    ask,
    states,
    stop,
    shows: () => observer.getCurrentResult().data,
    result: () => observer.getCurrentResult(),
    query: () => must(client.getQueryCache().find({ queryKey, exact: true })),
    /** What the server says from now on. */
    now: (answer: unknown) => {
      ask.mockImplementation(says(answer));
      ask.mockClear();
      states.length = 0;
    },
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
/** Long enough for a page to have been read. */
const read = () => vi.advanceTimersByTimeAsync(JUST_OPENED_MS);
const firstRound = () => vi.advanceTimersByTimeAsync(FIRST_MS);
const lookAgain = () => vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS);

const use = () => {
  window.dispatchEvent(new Event("pointermove"));
};

const refusal = (status: number) =>
  new ApiError(status === 404 ? "NOT_FOUND" : "FORBIDDEN", "no", status, "t");
const down = () => new ApiError("UPSTREAM_UNAVAILABLE", "down", 503, "t");

beforeEach(() => {
  vi.useFakeTimers();
  // Somebody has just opened the page.
  use();
  vi.spyOn(Math, "random").mockReturnValue(0);
  working = false;
  client = new QueryClient();
  client.mount();
  held = new HeldChanges(client);
  catchUp.mockReset().mockResolvedValue(true);
  refresher = new LiveRefresher(client, held, () => working, catchUp);
});

afterEach(() => {
  refresher.stop();
  client.unmount();
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("who the answers are for", () => {
  it("is known before anything is asked for", async () => {
    let answer: (known: boolean) => void = () => undefined;
    catchUp.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["a", "b"]);
    refresher.told(["orders"]);
    await firstRound();
    await lookAgain();
    expect(catchUp).toHaveBeenCalledOnce();
    expect(list.ask).not.toHaveBeenCalled();
    answer(true);
    await settle();
    expect(list.shows()).toEqual(["a", "b"]);
  });

  it("is asked about again when there was no answer, and no more often than a list", async () => {
    catchUp.mockResolvedValue(false);
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["a", "b"]);
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(6 * NEXT_ROUND_MS);
    expect(list.ask).not.toHaveBeenCalled();
    expect(catchUp.mock.calls.length).toBeGreaterThan(ROUNDS_AT_ONCE);
    expect(catchUp.mock.calls.length).toBeLessThanOrEqual(ROUNDS_AT_ONCE + 6);

    catchUp.mockResolvedValue(true);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS + FIRST_MS);
    expect(list.shows()).toEqual(["a", "b"]);
  });

  it("does not matter any more once the page belongs to the next person", async () => {
    let answer: (known: boolean) => void = () => undefined;
    catchUp.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["a", "b"]);
    refresher.told(["orders"]);
    await firstRound();
    refresher.stop();
    answer(true);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(list.ask).not.toHaveBeenCalled();
  });
});

describe("a list that has changed", () => {
  it("shows the new rows within a second, with no loading state on the way", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["a", "b"]);

    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(FIRST_MS - 1);
    expect(list.ask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(list.ask).toHaveBeenCalledOnce();
    expect(list.shows()).toEqual(["a", "b"]);
    expect(list.states).toEqual([
      { data: ["a", "b"], isFetching: false, isError: false },
    ]);
  });

  it("is not asked for when another list has changed", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["a", "b"]);
    refresher.told(["documents"]);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(list.ask).not.toHaveBeenCalled();
  });

  it("does not draw the page again when nothing on it is different", async () => {
    const list = page(LIST, [{ no: "SO-1", version: 1 }]);
    await settle();
    list.now([{ no: "SO-1", version: 2 }]);
    refresher.told(["orders"]);
    await firstRound();
    expect(list.ask).toHaveBeenCalledOnce();
    expect(list.states).toEqual([]);
  });

  it("is asked for once when many changes come together", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["b"]);
    refresher.told(["orders"]);
    refresher.told(["workflows", "orders"]);
    await vi.advanceTimersByTimeAsync(FIRST_MS / 2);
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(FIRST_MS / 2);
    expect(list.ask).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(list.ask).toHaveBeenCalledOnce();
  });

  it("is asked for at a moment that is a little different on each page", async () => {
    vi.mocked(Math.random).mockReturnValue(1);
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["b"]);
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(FIRST_MS + SPREAD_MS - 1);
    expect(list.ask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(list.ask).toHaveBeenCalledOnce();
  });

  it("is asked for once more when it changes while the answer is on its way", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["unused"]);
    let answer: (rows: string[]) => void = () => undefined;
    list.ask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    refresher.told(["orders"]);
    await firstRound();
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    // The first answer is still awaited, so nothing else was asked.
    expect(list.ask).toHaveBeenCalledOnce();

    list.ask.mockResolvedValue(["newest"]);
    answer(["old already"]);
    await lookAgain();
    expect(list.ask).toHaveBeenCalledTimes(2);
    expect(list.shows()).toEqual(["newest"]);
  });

  it("is asked for by the page that opens it next, when nobody looks at it", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.stop();
    list.now(["b"]);
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(list.ask).not.toHaveBeenCalled();
    expect(list.query().isStale()).toBe(true);
  });

  it("is left to the next page when it is closed before its turn", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["b"]);
    refresher.told(["orders"]);
    list.stop();
    await firstRound();
    expect(list.ask).not.toHaveBeenCalled();
    expect(list.query().isStale()).toBe(true);
    // And it is off the list: nothing looks for it every second from now on.
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(catchUp).toHaveBeenCalledOnce();
  });

  it("is asked for as the library would ask, with a signal that ends with the live updates", async () => {
    const meta: LiveMeta = { address: "/orders", whenChanged: "refresh" };
    const list = page(["the rows"], ["a"], { meta });
    await settle();
    list.now(["b"]);
    refresher.told(["orders"]);
    await firstRound();
    const [given] = must(list.ask.mock.lastCall);
    expect(given).toMatchObject({ queryKey: ["the rows"], meta });
    expect(given.client).toBe(client);
    expect(given.signal.aborted).toBe(false);
    refresher.stop();
    expect(given.signal.aborted).toBe(true);
  });

  it("is left alone when its page has no way to ask", async () => {
    // As one that is only ever given its data.
    client.setQueryData(LIST, ["a"]);
    const observer = new QueryObserver(client, {
      queryKey: LIST,
      staleTime: Infinity,
    });
    const close = observer.subscribe(() => undefined);
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(catchUp).toHaveBeenCalledOnce();
    close();
  });
});

describe("a list, while a person is in the middle of something", () => {
  it("waits for them, and a count in the frame does not", async () => {
    const list = page(LIST, ["a"]);
    const count = page(COUNT, 1, { meta: COUNT_META });
    await settle();
    list.now(["b"]);
    count.now(2);
    working = true;
    refresher.told(["orders"]);
    await firstRound();
    expect(count.shows()).toBe(2);
    expect(list.ask).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS * 5);
    expect(list.ask).not.toHaveBeenCalled();
    working = false;
    await lookAgain();
    expect(list.shows()).toEqual(["b"]);
    expect(count.ask).toHaveBeenCalledOnce();
  });

  it("asks nothing at all while their own change is on its way", async () => {
    const list = page(LIST, ["a"]);
    const count = page(COUNT, 1, { meta: COUNT_META });
    await settle();
    list.now(["b"]);
    count.now(2);
    let saved: () => void = () => undefined;
    const change = client.getMutationCache().build(client, {
      mutationFn: () =>
        new Promise<void>((resolve) => {
          saved = resolve;
        }),
    });
    void change.execute(undefined);
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(FIRST_MS + LOOK_AGAIN_MS * 3);
    expect(list.ask).not.toHaveBeenCalled();
    expect(count.ask).not.toHaveBeenCalled();
    saved();
    await lookAgain();
    expect(list.shows()).toEqual(["b"]);
    expect(count.shows()).toBe(2);
  });

  it("lets the page's own request finish first, and asks after it", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["unused"]);
    let answer: (rows: string[]) => void = () => undefined;
    list.ask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    void client.refetchQueries({ queryKey: LIST });
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(FIRST_MS + LOOK_AGAIN_MS);
    expect(list.ask).toHaveBeenCalledOnce();

    list.ask.mockResolvedValue(["after"]);
    answer(["before"]);
    await settle();
    expect(list.shows()).toEqual(["before"]);
    await lookAgain();
    expect(list.shows()).toEqual(["after"]);
  });

  it("drops an answer that the page's own request has overtaken, and asks once more", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now("unused");
    let answer: (rows: string[]) => void = () => undefined;
    list.ask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    refresher.told(["orders"]);
    await firstRound();

    // As after a press: the page asks by itself, and that answer is there first.
    list.ask.mockResolvedValue(["after the press"]);
    await client.refetchQueries({ queryKey: LIST });
    list.ask.mockResolvedValue(["newest"]);
    answer(["before the press"]);
    await settle();
    expect(list.shows()).toEqual(["after the press"]);
    await firstRound();
    expect(list.shows()).toEqual(["newest"]);
  });
});

describe("a list, when a person begins something while the answer is on its way", () => {
  /** The list has been asked for, and its answer comes when the test says. */
  async function askSlowly(list: ReturnType<typeof page>) {
    await settle();
    list.now("unused");
    let give: (answer: unknown) => void = () => undefined;
    list.ask.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          give = (answer) => {
            if (answer instanceof Error) reject(answer);
            else resolve(answer);
          };
        }),
    );
    refresher.told(["orders"]);
    await firstRound();
    expect(list.ask).toHaveBeenCalledOnce();
    working = true;
    return async (answer: unknown) => {
      give(answer);
      await settle();
    };
  }

  it("keeps its rows, and shows the newest when they are done", async () => {
    const list = page(LIST, ["a"]);
    const answer = await askSlowly(list);
    list.ask.mockResolvedValue(["newest"]);
    await answer(["b"]);
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS * 5);
    expect(list.states).toEqual([]);
    expect(list.ask).toHaveBeenCalledOnce();

    working = false;
    await lookAgain();
    expect(list.shows()).toEqual(["newest"]);
  });

  it("keeps them too when the list is no longer theirs", async () => {
    const list = page(LIST, ["a"]);
    const answer = await askSlowly(list);
    list.ask.mockRejectedValue(refusal(403));
    await answer(refusal(403));
    expect(list.states).toEqual([]);

    working = false;
    await lookAgain();
    expect(list.result().isError).toBe(true);
  });

  it("is not asked for again for the same rows", async () => {
    const list = page(LIST, ["a"]);
    const answer = await askSlowly(list);
    await answer(["a"]);
    working = false;
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(list.ask).toHaveBeenCalledOnce();
  });
});

describe("the count of a list whose page is open", () => {
  /** As `useCountInStep` says it, beside the menu's own. Returns the way to close the page. */
  const comesWith = ({ ask }: ReturnType<typeof page>) =>
    new QueryObserver(client, {
      queryKey: COUNT,
      queryFn: ask,
      enabled: false,
      meta: { ...COUNT_META, broughtBy: hashKey(LIST) },
    }).subscribe(() => undefined);

  const openPage = (rows: unknown) => {
    const list = page(LIST, rows);
    const count = page(COUNT, 1, { meta: COUNT_META });
    const close = comesWith(count);
    return {
      list,
      count,
      close: () => {
        close();
        list.stop();
      },
    };
  };

  it("is left to the page, whose answer brings it", async () => {
    const { list, count } = openPage(["a"]);
    await settle();
    list.now(["a", "b"]);
    count.now(2);
    refresher.told(["orders"]);
    await firstRound();
    expect(list.shows()).toEqual(["a", "b"]);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(list.ask).toHaveBeenCalledOnce();
    expect(count.ask).not.toHaveBeenCalled();
  });

  it("waits with the page for a person who is in the middle of something", async () => {
    const { list, count } = openPage(["a"]);
    await settle();
    list.now(["a", "b"]);
    count.now(2);
    working = true;
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS * 5);
    expect(count.states).toEqual([]);
    expect(list.states).toEqual([]);

    working = false;
    await lookAgain();
    expect(list.shows()).toEqual(["a", "b"]);
    expect(count.ask).not.toHaveBeenCalled();
  });

  it("does not make the page ask a second time while its answer is on its way", async () => {
    const { list, count } = openPage(["a"]);
    await settle();
    list.now("asked again");
    let answer: (rows: string[]) => void = () => undefined;
    list.ask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    count.now(2);
    refresher.told(["orders"]);
    await firstRound();
    // Other news starts a round, which finds the count still waiting.
    refresher.told(["documents"]);
    await firstRound();
    answer(["a", "b"]);
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS * 2);
    expect(list.shows()).toEqual(["a", "b"]);
    expect(list.ask).toHaveBeenCalledOnce();
    expect(count.ask).not.toHaveBeenCalled();
  });

  it("is asked for by itself when the page is closed before its turn", async () => {
    const { list, count, close } = openPage(["a"]);
    await settle();
    list.now(["a", "b"]);
    count.now(2);
    working = true;
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS * 2);
    close();
    await lookAgain();
    expect(count.shows()).toBe(2);
    expect(list.ask).not.toHaveBeenCalled();
  });

  it("goes on waiting while the server does not answer the page", async () => {
    const { list, count, close } = openPage(["a"]);
    await settle();
    list.now(down());
    count.now(2);
    refresher.told(["orders"]);
    await firstRound();
    expect(list.ask).toHaveBeenCalledOnce();
    expect(count.ask).not.toHaveBeenCalled();
    close();
    await lookAgain();
    expect(count.shows()).toBe(2);
  });

  it("makes the page ask when only the count was found out of date", async () => {
    const { list, count, close } = openPage(["a"]);
    await settle();
    close();
    count.now(down());
    refresher.told(["orders"]);
    await firstRound();
    expect(count.ask).toHaveBeenCalledOnce();

    // The page is opened again, and asks for itself while the count still waits.
    const again = page(LIST, ["a", "b"]);
    const stop = comesWith(count);
    await settle();
    again.ask.mockClear();
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS * 2);
    expect(again.ask).toHaveBeenCalledOnce();
    expect(count.ask).toHaveBeenCalledOnce();
    expect(list.ask).toHaveBeenCalledOnce();
    stop();
  });
});

describe("a page about one record", () => {
  it("keeps what the person is reading, and says that there is something newer", async () => {
    const order = page(RECORD, { quantity: 10, version: 1 });
    await settle();
    await read();
    order.now({ quantity: 12, version: 2 });
    const told = vi.fn();
    held.subscribe(told);
    expect(held.latest()).toBe(0);

    refresher.told(["orders"]);
    await firstRound();
    expect(order.ask).toHaveBeenCalledOnce();
    expect(order.states).toEqual([]);
    // The version is the one of what they read, so the server can still refuse.
    expect(order.shows()).toEqual({ quantity: 10, version: 1 });
    expect(held.latest()).not.toBe(0);
    expect(told).toHaveBeenCalledOnce();

    held.showAll();
    expect(order.shows()).toEqual({ quantity: 12, version: 2 });
    expect(held.latest()).toBe(0);
    expect(order.ask).toHaveBeenCalledOnce();
  });

  it("says nothing when another record of the list changed", async () => {
    const order = page(RECORD, { quantity: 10 });
    await settle();
    await read();
    order.now({ quantity: 10 });
    refresher.told(["orders"]);
    await firstRound();
    expect(order.ask).toHaveBeenCalledOnce();
    expect(held.latest()).toBe(0);
  });

  it("says nothing of a new version alone, and does not take it over", async () => {
    const order = page(RECORD, { quantity: 10, version: 1 });
    await settle();
    await read();
    order.now({ quantity: 10, version: 2 });
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).toBe(0);
    expect(order.shows()).toEqual({ quantity: 10, version: 1 });
  });

  it("does not wait for a person who is typing: it changes nothing under them", async () => {
    const order = page(RECORD, { quantity: 10 });
    await settle();
    await read();
    order.now({ quantity: 12 });
    working = true;
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).not.toBe(0);
    expect(order.shows()).toEqual({ quantity: 10 });
  });

  it("takes a change that comes just after it opened, before anybody has read it", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    expect(order.shows()).toEqual({ step: 2 });
    expect(held.latest()).toBe(0);

    // From then on it is being read.
    order.now({ step: 3 });
    refresher.told(["orders"]);
    await firstRound();
    expect(order.shows()).toEqual({ step: 2 });
    expect(held.latest()).not.toBe(0);
  });

  it("tells of such a change too when a form is open, because the form does not follow", async () => {
    const forget = registerDirtyForm(() => false);
    try {
      const record = page(RECORD, { quantity: 10 });
      await settle();
      record.now({ quantity: 12 });

      refresher.told(["orders"]);
      await firstRound();

      expect(record.shows()).toEqual({ quantity: 10 });
      expect(held.latest()).toBe(1);
    } finally {
      forget();
    }
  });

  it("counts a second change as news, and the same one again as none", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    const first = held.latest();

    refresher.told(["orders"]);
    await firstRound();
    expect(order.ask).toHaveBeenCalledTimes(2);
    expect(held.latest()).toBe(first);

    order.now({ step: 3 });
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).not.toBe(first);
    held.showAll();
    expect(order.shows()).toEqual({ step: 3 });
  });

  it("forgets a change that was taken back", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    order.now({ step: 1 });
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).toBe(0);
  });

  it("forgets it when the page asked by itself, and asks once more", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).not.toBe(0);

    // As after a press: the page renews itself.
    await client.refetchQueries({ queryKey: RECORD });
    expect(order.shows()).toEqual({ step: 2 });
    expect(held.latest()).toBe(0);
    order.ask.mockClear();
    await firstRound();
    expect(order.ask).toHaveBeenCalledOnce();
    expect(held.latest()).toBe(0);
  });

  it("shows the latest when it is opened again", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    order.stop();
    expect(held.latest()).toBe(0);
    expect(client.getQueryData(RECORD)).toEqual({ step: 2 });
  });

  it("says so when the record is gone, and finds the page's own words for it when asked", async () => {
    const beside = page([...RECORD, { with: "its lines" }], "the same");
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now(refusal(404));
    refresher.told(["orders"]);
    await firstRound();
    expect(order.states).toEqual([]);
    const first = held.latest();
    expect(first).not.toBe(0);
    // Told once, however often it is asked for.
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).toBe(first);

    beside.now("the same");
    held.showAll();
    await settle();
    expect(order.result().isError).toBe(true);
    expect(held.latest()).toBe(0);
    // Only the record itself is asked for again, and not what starts with its address.
    expect(beside.ask).not.toHaveBeenCalled();
  });

  it("takes the word of it away when the page of a record that is gone is left", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now(refusal(404));
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).not.toBe(0);
    order.stop();
    expect(held.latest()).toBe(0);
  });

  it("forgets it with a record that the page itself puts away, and does not bring that back", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).not.toBe(0);

    // As after a delete.
    client.removeQueries({ queryKey: RECORD });
    expect(held.latest()).toBe(0);
    order.stop();
    expect(client.getQueryData(RECORD)).toBeUndefined();
  });

  it("keeps its word while the page asks by itself, and when that brings nothing new", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    const told = held.latest();
    expect(told).not.toBe(0);

    order.now({ step: 1 });
    const asking = client.refetchQueries({ queryKey: RECORD });
    expect(held.latest()).toBe(told);
    await asking;
    expect(held.latest()).toBe(told);
  });

  it("shows at once what came in place of a refusal: nobody has read it yet", async () => {
    const order = page(RECORD, refusal(404));
    await settle();
    await read();
    order.now({ step: 1 });
    refresher.told(["orders"]);
    await firstRound();
    expect(order.result()).toMatchObject({ isError: false, data: { step: 1 } });
    expect(held.latest()).toBe(0);
  });
});

describe("when the answer is not one", () => {
  it("lets a list that is no longer theirs say so in its own words", async () => {
    const list = page(LIST, ["a"]);
    const filtered = page([...LIST, { page: 2 }], ["c"]);
    await settle();
    list.now(refusal(403));
    filtered.now(["c"]);
    refresher.told(["orders"]);
    await firstRound();
    // The quiet request, and then the page's own, for this list and no other.
    expect(list.ask).toHaveBeenCalledTimes(2);
    expect(list.result().error).toBeInstanceOf(ApiError);
    expect(filtered.ask).toHaveBeenCalledOnce();
  });

  it.each([400, 403, 404, 410, 422])(
    "takes a %i for the server's last word",
    async (status) => {
      const order = page(RECORD, { step: 1 });
      await settle();
      await read();
      order.now(refusal(status));
      refresher.told(["orders"]);
      await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
      expect(order.ask).toHaveBeenCalledOnce();
      expect(held.latest()).not.toBe(0);
    },
  );

  it("does not ask twice, or flash, on a page that shows a refusal already", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(refusal(403));
    await client.refetchQueries({ queryKey: LIST });
    list.ask.mockClear();
    list.states.length = 0;
    refresher.told(["orders"]);
    await firstRound();
    expect(list.ask).toHaveBeenCalledOnce();
    expect(list.states).toEqual([]);
  });

  it("shows the list again once the server lets it", async () => {
    const list = page(LIST, refusal(403));
    await settle();
    expect(list.result().isError).toBe(true);
    list.now(["mine now"]);
    refresher.told(["orders"]);
    await firstRound();
    expect(list.result()).toMatchObject({ isError: false, data: ["mine now"] });
  });

  it("takes the refusal away when the same rows are there again", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(refusal(403));
    await client.refetchQueries({ queryKey: LIST });
    expect(list.result()).toMatchObject({ isError: true, data: ["a"] });
    list.now(["a"]);
    refresher.told(["orders"]);
    await firstRound();
    expect(list.result()).toMatchObject({ isError: false, data: ["a"] });
  });

  it("keeps the rows when the server is down, and asks again later", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(down());
    refresher.told(["orders"]);
    await firstRound();
    expect(list.ask).toHaveBeenCalledOnce();
    expect(list.states).toEqual([]);

    list.now(["b"]);
    await firstRound();
    expect(list.shows()).toEqual(["b"]);
  });
});

describe("another person at the same tab", () => {
  it("is not shown the answer of the one before", async () => {
    const order = page(RECORD, { step: "of the first person" });
    const list = page(LIST, ["of the first person"]);
    await settle();
    await read();
    const answers: ((value: unknown) => void)[] = [];
    for (const shown of [order, list]) {
      shown.now("unused");
      shown.ask.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answers.push(resolve);
          }),
      );
    }
    refresher.told(["orders"]);
    await firstRound();
    expect(answers).toHaveLength(2);

    // What `forgetShown` does before the next person's name is on the page.
    order.ask.mockResolvedValue({ step: "of the second person" });
    list.ask.mockResolvedValue(["of the second person"]);
    void client.resetQueries();
    for (const answer of answers) answer("of the first person, late");
    await settle();
    expect(order.shows()).toEqual({ step: "of the second person" });
    expect(list.shows()).toEqual(["of the second person"]);
    expect(held.latest()).toBe(0);
    // Not for a moment either.
    const seen = [...order.states, ...list.states].map(({ data }) => data);
    expect(seen).not.toContain("of the first person, late");
  });

  it("is not told of a change that waited for the one before", async () => {
    const order = page(RECORD, { step: 1 });
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).not.toBe(0);
    void client.resetQueries();
    expect(held.latest()).toBe(0);
    held.showAll();
    expect(order.shows()).toBeUndefined();
  });
});

describe("the pace", () => {
  it("is quick for a few changes and slow for a stream of them", async () => {
    const list = page(LIST, 0);
    await settle();
    let answer = 0;
    list.now("unused");
    list.ask.mockImplementation(() => Promise.resolve((answer += 1)));
    /** Asks as often as a change every tenth of a second makes it. */
    const churn = async (ms: number) => {
      for (let passed = 0; passed < ms; passed += 100) {
        refresher.told(["orders"]);
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    await churn(ROUNDS_AT_ONCE * (FIRST_MS + 100));
    const burst = list.ask.mock.calls.length;
    expect(burst).toBeGreaterThanOrEqual(ROUNDS_AT_ONCE - 1);
    expect(burst).toBeLessThanOrEqual(ROUNDS_AT_ONCE);

    list.ask.mockClear();
    await churn(60_000);
    // One round in ten seconds, and what was left of the burst.
    expect(list.ask.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(list.ask.mock.calls.length).toBeLessThanOrEqual(7);
    // And the last change is never lost.
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS * 2);
    expect(list.shows()).toBe(answer);
  });

  it("is quick again after a quiet while", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["b"]);
    for (let round = 0; round < ROUNDS_AT_ONCE; round += 1) {
      refresher.told(["orders"]);
      await firstRound();
    }
    expect(list.ask).toHaveBeenCalledTimes(ROUNDS_AT_ONCE);
    refresher.told(["orders"]);
    await firstRound();
    expect(list.ask).toHaveBeenCalledTimes(ROUNDS_AT_ONCE);

    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS * 2);
    expect(list.ask).toHaveBeenCalledTimes(ROUNDS_AT_ONCE + 1);
    refresher.told(["orders"]);
    await firstRound();
    expect(list.ask).toHaveBeenCalledTimes(ROUNDS_AT_ONCE + 2);
  });
});

describe("in front of nobody", () => {
  const HALF_AN_HOUR = 30 * 60_000;

  it("asks for nothing, and for what has changed when somebody is back", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["a", "b"]);
    await vi.advanceTimersByTimeAsync(HALF_AN_HOUR);
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(HALF_AN_HOUR);
    expect(catchUp).not.toHaveBeenCalled();
    expect(list.ask).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    use();
    await firstRound();
    expect(list.shows()).toEqual(["a", "b"]);
  });

  it("does not ask a server that is away again and again", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(down());
    refresher.told(["orders"]);
    await vi.advanceTimersByTimeAsync(HALF_AN_HOUR);
    expect(list.ask).toHaveBeenCalled();
    list.ask.mockClear();
    await vi.advanceTimersByTimeAsync(HALF_AN_HOUR);
    expect(list.ask).not.toHaveBeenCalled();

    list.now(["a", "b"]);
    use();
    await firstRound();
    expect(list.shows()).toEqual(["a", "b"]);
  });
});

describe("when the stream has just opened", () => {
  it("asks for all that is live, because what changed before was not told", async () => {
    const list = page(LIST, ["a"]);
    const order = page(RECORD, { step: 1 });
    const other = page(["auth", "options"], "same");
    await settle();
    for (const shown of [list, order, other]) shown.now("unused");
    list.ask.mockResolvedValue(["b"]);
    order.ask.mockResolvedValue({ step: 1 });
    refresher.opened();
    await firstRound();
    expect(list.shows()).toEqual(["b"]);
    expect(order.ask).toHaveBeenCalledOnce();
    expect(other.ask).not.toHaveBeenCalled();
  });

  it("asks for what the page has asked for only now as well, because nothing asks for it later", async () => {
    const count = page(COUNT, 1, { meta: COUNT_META });
    await settle();
    count.now(2);
    refresher.opened();
    await firstRound();
    expect(count.shows()).toBe(2);
  });
});

describe("a look, while nobody tells of a change", () => {
  it("asks for the lists and the counts, and not for a page about one record", async () => {
    const list = page(LIST, ["a"]);
    const count = page(COUNT, 1, { meta: COUNT_META });
    const order = page(RECORD, { step: 1 });
    // Not live, so it has a clock of its own.
    const other = page(["auth", "options"], "same", {
      refetchInterval: NEXT_ROUND_MS,
    });
    await settle();
    list.now(["b"]);
    count.now(2);
    order.now({ step: 2 });
    other.now("other");
    refresher.look();
    await firstRound();
    expect(list.shows()).toEqual(["b"]);
    expect(count.shows()).toBe(2);
    expect(order.ask).not.toHaveBeenCalled();
    expect(other.ask).not.toHaveBeenCalled();
  });

  it("waits for a person who is in the middle of something, as news does", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now(["b"]);
    working = true;
    refresher.look();
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS * 5);
    expect(list.ask).not.toHaveBeenCalled();
    working = false;
    await lookAgain();
    expect(list.shows()).toEqual(["b"]);
  });

  it("makes the page that is opened next ask, and does not ask for it itself", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.stop();
    list.now(["b"]);
    refresher.look();
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(list.ask).not.toHaveBeenCalled();
    expect(list.query().isStale()).toBe(true);
  });
});

describe("the way to stop", () => {
  it("asks nothing more, and lets go of what it held", async () => {
    const order = page(RECORD, { step: 1 });
    const list = page(LIST, ["a"]);
    await settle();
    await read();
    order.now({ step: 2 });
    refresher.told(["orders"]);
    await firstRound();
    expect(held.latest()).not.toBe(0);

    list.now(["b"]);
    const timers = vi.getTimerCount();
    refresher.told(["orders"]);
    expect(vi.getTimerCount()).toBe(timers + 1);
    catchUp.mockClear();
    refresher.stop();
    expect(held.latest()).toBe(0);
    // Its timer is gone, and its ear at the store.
    expect(vi.getTimerCount()).toBe(timers);
    expect(client.getQueryCache().hasListeners()).toBe(false);

    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    refresher.told(["orders"]);
    refresher.opened();
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS * 200);
    use();
    await vi.advanceTimersByTimeAsync(NEXT_ROUND_MS);
    expect(catchUp).not.toHaveBeenCalled();
    expect(list.ask).not.toHaveBeenCalled();
    expect(order.shows()).toEqual({ step: 1 });
  });

  it("drops an answer that is still on its way", async () => {
    const list = page(LIST, ["a"]);
    await settle();
    list.now("unused");
    let answer: (rows: string[]) => void = () => undefined;
    list.ask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    refresher.told(["orders"]);
    await firstRound();
    refresher.stop();
    answer(["late"]);
    await settle();
    expect(list.shows()).toEqual(["a"]);
  });
});
