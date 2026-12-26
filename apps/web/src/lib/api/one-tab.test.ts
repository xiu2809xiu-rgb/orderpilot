import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONGEST_WAIT_MS, oneTabAtATime } from "./one-tab";

/** The browser's lock manager, as far as the app uses it: one holder at a time, in the order they asked. */
function fakeLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request<T>(
      _name: string,
      { signal }: { signal: AbortSignal },
      work: () => Promise<T>,
    ): Promise<T> {
      const turn = new Promise<void>((resolve, reject) => {
        void last.then(() => {
          resolve();
        });
        signal.addEventListener("abort", () => {
          reject(new DOMException("The wait ended.", "AbortError"));
        });
      });
      const run = turn.then(work);
      last = run.catch(() => undefined);
      return run;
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

  it("stops waiting for a tab that never finishes, once it has waited longer than a renewal can take", async () => {
    giveTheBrowser(fakeLocks());
    const frozen = openWork();
    const mine = openWork();
    void oneTabAtATime(frozen.work);
    const waiting = oneTabAtATime(mine.work);
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS - 1);
    expect(mine.work).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(mine.work).toHaveBeenCalledTimes(1);
    mine.end("done");
    await expect(waiting).resolves.toBe("done");
  });

  it("does not cut short work that takes longer than the longest wait", async () => {
    giveTheBrowser(fakeLocks());
    const slow = openWork();
    const running = oneTabAtATime(slow.work);
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS * 2);
    slow.end("done at last");
    await expect(running).resolves.toBe("done at last");
    expect(slow.work).toHaveBeenCalledTimes(1);
  });

  it("does the work when the browser refuses to give out a lock", async () => {
    giveTheBrowser({
      request: () => Promise.reject(new DOMException("no", "SecurityError")),
    });
    const work = vi.fn(() => Promise.resolve("done"));
    await expect(oneTabAtATime(work)).resolves.toBe("done");
    expect(work).toHaveBeenCalledTimes(1);
  });
});
