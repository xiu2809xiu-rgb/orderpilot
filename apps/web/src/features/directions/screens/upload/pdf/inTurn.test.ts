import { describe, expect, it, vi } from "vitest";
import { inTurn } from "./inTurn";

/** A job that ends when it is told to, and says when it began. */
function job() {
  let end: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const run = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        end = resolve;
        fail = reject;
      }),
  );
  return {
    run,
    end: () => {
      end();
    },
    fail: () => {
      fail(new Error("no"));
    },
  };
}

const settled = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

describe("jobs in turn", () => {
  it("begins one only when the one before has ended", async () => {
    const add = inTurn();
    const [first, second] = [job(), job()];
    add(first.run);
    add(second.run);
    await settled();
    expect(first.run).toHaveBeenCalledTimes(1);
    expect(second.run).not.toHaveBeenCalled();
    first.end();
    await settled();
    expect(second.run).toHaveBeenCalledTimes(1);
  });

  it("goes on after one that failed", async () => {
    const add = inTurn();
    const [first, second] = [job(), job()];
    add(first.run);
    add(second.run);
    await settled();
    first.fail();
    await settled();
    expect(second.run).toHaveBeenCalledTimes(1);
  });

  it("begins a later one at once when nothing is waiting", async () => {
    const add = inTurn();
    const [first, second] = [job(), job()];
    add(first.run);
    await settled();
    first.end();
    await settled();
    add(second.run);
    await settled();
    expect(second.run).toHaveBeenCalledTimes(1);
  });
});
