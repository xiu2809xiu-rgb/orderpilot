import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONGEST_TURN_MS, oneTabAtATime } from "./one-tab";

interface Waiting {
  clientId: string;
  begin: () => void;
}

/**
 * The browser's lock manager, as far as the app uses it: for each name one
 * holder at a time, in the order they asked. Each one that asks is a tab.
 */
function fakeLocks() {
  const queues = new Map<string, Waiting[]>();
  let tabs = 0;
  return {
    query: () =>
      Promise.resolve({
        held: [...queues].flatMap(([name, [first]]) =>
          first ? [{ name, clientId: first.clientId }] : [],
        ),
      }),
    request<T>(
      name: string,
      { signal }: { signal: AbortSignal },
      work: () => Promise<T>,
    ): Promise<T> {
      const queue = queues.get(name) ?? [];
      queues.set(name, queue);
      tabs += 1;
      return new Promise<T>((resolve, reject) => {
        let begun = false;
        const me: Waiting = {
          clientId: `tab-${String(tabs)}`,
          begin: () => {
            begun = true;
            resolve(work().finally(leave));
          },
        };
        const leave = () => {
          queue.splice(queue.indexOf(me), 1);
          queue[0]?.begin();
        };
        signal.addEventListener("abort", () => {
          if (begun) return;
          queue.splice(queue.indexOf(me), 1);
          reject(new DOMException("The wait ended.", "AbortError"));
        });
        queue.push(me);
        if (queue[0] === me) me.begin();
      });
    },
  };
}

function giveTheBrowser(locks: unknown) {
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: locks,
  });
}

/** Work that ends when the test says so. */
function openWork() {
  let end: (value: string) => void = () => undefined;
  const work = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        end = resolve;
      }),
  );
  return {
    work,
    end: (value: string) => {
      end(value);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "locks");
});

describe("one tab at a time", () => {
  it("does the work at once where the browser gives out no locks", async () => {
    expect("locks" in navigator).toBe(false);
    await expect(oneTabAtATime(() => Promise.resolve("done"))).resolves.toBe(
      "done",
    );
  });

  it("holds the second tab back until the first has finished", async () => {
    giveTheBrowser(fakeLocks());
    const first = openWork();
    const second = openWork();
    const one = oneTabAtATime(first.work);
    const two = oneTabAtATime(second.work);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(first.work).toHaveBeenCalledTimes(1);
    expect(second.work).not.toHaveBeenCalled();

    first.end("the first");
    await expect(one).resolves.toBe("the first");
    await vi.advanceTimersByTimeAsync(0);
    expect(second.work).toHaveBeenCalledTimes(1);
    second.end("the second");
    await expect(two).resolves.toBe("the second");
  });

  it("lets the next tab work after one whose work failed, and hands that failure to its own caller", async () => {
    giveTheBrowser(fakeLocks());
    const work = vi.fn(() => Promise.reject(new Error("no answer")));
    const one = oneTabAtATime(work);
    const two = oneTabAtATime(() => Promise.resolve("the second"));
    await expect(one).rejects.toThrow("no answer");
    await expect(two).resolves.toBe("the second");
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("waits on for as long as one tab after the other has its turn", async () => {
    giveTheBrowser(fakeLocks());
    const before = [openWork(), openWork(), openWork()];
    const mine = openWork();
    for (const { work } of before) void oneTabAtATime(work);
    const waiting = oneTabAtATime(mine.work);
    // A server that hangs: each turn takes almost as long as one can.
    for (const { work, end } of before) {
      await vi.advanceTimersByTimeAsync(LONGEST_TURN_MS - 5_000);
      expect(work).toHaveBeenCalledTimes(1);
      expect(mine.work).not.toHaveBeenCalled();
      end("no answer");
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(mine.work).toHaveBeenCalledTimes(1);
    mine.end("done");
    await expect(waiting).resolves.toBe("done");
  });

  it("stops waiting for a frozen tab, and those behind it take turns among themselves", async () => {
    giveTheBrowser(fakeLocks());
    const frozen = openWork();
    void oneTabAtATime(frozen.work);
    await vi.advanceTimersByTimeAsync(1_000);
    const second = openWork();
    const third = openWork();
    const two = oneTabAtATime(second.work);
    const three = oneTabAtATime(third.work);
    await vi.advanceTimersByTimeAsync(LONGEST_TURN_MS - 1);
    expect(second.work).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(second.work).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(third.work).not.toHaveBeenCalled();

    second.end("the second");
    await expect(two).resolves.toBe("the second");
    await vi.advanceTimersByTimeAsync(0);
    expect(third.work).toHaveBeenCalledTimes(1);
    third.end("the third");
    await expect(three).resolves.toBe("the third");
    expect(frozen.work).toHaveBeenCalledTimes(1);
  });

  it("does not cut short work that takes longer than the longest turn", async () => {
    giveTheBrowser(fakeLocks());
    const slow = openWork();
    const running = oneTabAtATime(slow.work);
    await vi.advanceTimersByTimeAsync(LONGEST_TURN_MS * 2);
    slow.end("done at last");
    await expect(running).resolves.toBe("done at last");
    expect(slow.work).toHaveBeenCalledTimes(1);
  });

  it("does not do such work a second time when it fails in the end", async () => {
    giveTheBrowser(fakeLocks());
    const work = vi.fn(
      () =>
        new Promise<never>((_resolve, reject) => {
          setTimeout(() => {
            reject(new Error("no answer"));
          }, LONGEST_TURN_MS * 2);
        }),
    );
    const failure = expect(oneTabAtATime(work)).rejects.toThrow("no answer");
    await vi.advanceTimersByTimeAsync(LONGEST_TURN_MS * 2);
    expect(work).toHaveBeenCalledTimes(1);
    await failure;
  });

  it.each(["query", "request"] as const)(
    "does the work when the browser refuses a lock at the %s",
    async (refused) => {
      giveTheBrowser({
        ...fakeLocks(),
        [refused]: () =>
          Promise.reject(new DOMException("no", "SecurityError")),
      });
      const work = vi.fn(() => Promise.resolve("done"));
      await expect(oneTabAtATime(work)).resolves.toBe("done");
      expect(work).toHaveBeenCalledTimes(1);
    },
  );
});
