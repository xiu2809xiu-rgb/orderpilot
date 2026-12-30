import type { LiveList } from "@orderpilot/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { openLine, type Line } from "@/test/liveLine";
import { must } from "@/test/must";
import {
  FIRST_WAIT_MS,
  GOOD_MS,
  HIDDEN_MS,
  keepConnected,
  LISTEN_EVERY_MS,
  LONGEST_WAIT_MS,
  SILENCE_MS,
} from "./live-connection";

let visibility: DocumentVisibilityState = "visible";

function look(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}
const use = () => {
  window.dispatchEvent(new Event("pointermove"));
};

/** A server that answers each try as the test says, and with a new line when it says nothing. */
function setup(refusals: Error[] = [], newLine: () => Line = openLine) {
  const lines: Line[] = [];
  const signals: AbortSignal[] = [];
  const open = vi.fn((signal: AbortSignal) => {
    signals.push(signal);
    const refusal = refusals.shift();
    if (refusal) return Promise.reject(refusal);
    const line = newLine();
    lines.push(line);
    // As fetch does: an abort breaks the body.
    signal.addEventListener("abort", () => {
      line.snap(signal.reason);
    });
    return Promise.resolve(line.body);
  });
  const onOpen = vi.fn();
  const onClose = vi.fn();
  const onChange = vi.fn<(lists: readonly LiveList[]) => void>();
  const stop = keepConnected({ open, onOpen, onClose, onChange });
  stops.push(stop);
  return {
    open,
    onOpen,
    onClose,
    onChange,
    stop,
    signals,
    line: (at = lines.length - 1) => must(lines[at]),
  };
}

const stops: (() => void)[] = [];
const settle = () => vi.advanceTimersByTimeAsync(0);
/** What the server sends when a list has changed. */
const news = (list: LiveList) =>
  `data: ${JSON.stringify({ lists: [list] })}\n\n`;
const busy = (retryAfterSeconds: number | null = null) =>
  new ApiError("RATE_LIMITED", "busy", 429, "t", [], true, retryAfterSeconds);

beforeEach(() => {
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
  // The shortest of the spread, so that the waits are the constants.
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.useFakeTimers();
  // Somebody has just opened the page.
  use();
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("keepConnected, while the line is open", () => {
  it("says that it is open, and which lists have changed", async () => {
    const { line, onOpen, onChange } = setup();
    await settle();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();

    line().tell("orders", "workflows");
    await settle();
    expect(onChange.mock.calls).toEqual([[["orders", "workflows"]]]);
  });

  it("leaves out a list that this page does not know yet", async () => {
    const { line, onChange } = setup();
    await settle();
    line().tell("a-list-of-tomorrow");
    line().tell("a-list-of-tomorrow", "orders");
    await settle();
    expect(onChange.mock.calls).toEqual([[["orders"]]]);
  });

  it("takes silence for a dead line, and a sign of life for a living one", async () => {
    const { line, open, signals } = setup();
    await settle();
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1);
    line().say(": still here\n\n");
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1);
    expect(must(signals[0]).aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(LISTEN_EVERY_MS);
    expect(must(signals[0]).aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("gives up a line that opens and never says a word", async () => {
    const { open, signals } = setup([], () => openLine(null));
    await settle();
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1);
    expect(must(signals[0]).aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(must(signals[0]).aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("notices soon after a sleep of the computer, in which every timer stood still", async () => {
    const { open, signals } = setup();
    await settle();
    vi.setSystemTime(Date.now() + SILENCE_MS);
    await vi.advanceTimersByTimeAsync(LISTEN_EVERY_MS);
    expect(must(signals[0]).aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("opens a new line after a message it cannot read, so that nothing is missed", async () => {
    const { line, open, onOpen, onChange } = setup();
    await settle();
    line().say("data: not JSON\n\n");
    line().tell("orders");
    await settle();
    expect(onChange).not.toHaveBeenCalled();
    expect(line(0).cancelled).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(open).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});

describe("keepConnected, and what it says of the end of the line", () => {
  it.each<[string, (page: ReturnType<typeof setup>) => Promise<unknown>]>([
    [
      "the server ends it",
      (page) => {
        page.line().end();
        return settle();
      },
    ],
    ["it falls silent", () => vi.advanceTimersByTimeAsync(SILENCE_MS)],
    [
      "nobody looks at the tab",
      () => {
        look("hidden");
        return vi.advanceTimersByTimeAsync(HIDDEN_MS);
      },
    ],
    [
      "nobody listens any more",
      (page) => {
        page.stop();
        return settle();
      },
    ],
  ])("says so once, when %s", async (_how, end) => {
    const page = setup();
    await settle();
    expect(page.onClose).not.toHaveBeenCalled();
    await end(page);
    expect(page.onClose).toHaveBeenCalledOnce();
    // Nor again for what the old line does after that.
    page.stop();
    await settle();
    expect(page.onClose).toHaveBeenCalledOnce();
  });

  it("says nothing for one that never opened", async () => {
    const page = setup([new TypeError("nobody answers"), busy(40)]);
    await settle();
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(page.open).toHaveBeenCalledTimes(2);
    page.stop();
    await settle();
    expect(page.onClose).not.toHaveBeenCalled();
  });

  it("hears nothing more from a line that it has given up, not even what had arrived", async () => {
    const page = setup();
    await settle();
    page.onChange.mockImplementationOnce(() => {
      page.stop();
    });
    // Two pieces of news that come at once.
    page.line().say(`${news("orders")}${news("documents")}`);
    await settle();
    expect(page.onChange).toHaveBeenCalledExactlyOnceWith(["orders"]);
  });
});

describe("keepConnected, when the line ends", () => {
  it("opens it again after a short wait, and says so", async () => {
    const { line, open, onOpen } = setup();
    await settle();
    line().end();
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS - 1);
    expect(open).toHaveBeenCalledOnce();
    // The wait, and nothing that still listens to the line that ended.
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("spreads the pages out: the wait is up to twice as long", async () => {
    vi.mocked(Math.random).mockReturnValue(0.5);
    const { line, open } = setup();
    await settle();
    line().end();
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS * 1.5 - 1);
    expect(open).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("waits twice as long after each failure, and never more than a minute", async () => {
    const down = () => new TypeError("nobody answers");
    const { open } = setup(Array.from({ length: 9 }, down));
    await settle();
    const waits: number[] = [];
    for (let tries = 1; tries <= 9; tries += 1) {
      const from = performance.now();
      while (open.mock.calls.length === tries) {
        await vi.advanceTimersByTimeAsync(500);
      }
      waits.push(performance.now() - from);
    }
    expect(waits.slice(0, 7)).toEqual(
      [1, 2, 4, 8, 16, 32, 60].map((seconds) => seconds * 1_000),
    );
    expect(Math.max(...waits)).toBe(LONGEST_WAIT_MS);
  });

  it("starts small again after a line that lived for a while, and not after one that did not", async () => {
    const down = () => new TypeError("nobody answers");
    const { line, open } = setup([down(), down()]);
    // Two refusals: one second and two. The third try opens.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(open).toHaveBeenCalledTimes(3);
    line().end();
    // It had not lived, so this is the third failure in a row: four seconds.
    await vi.advanceTimersByTimeAsync(3_999);
    expect(open).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(4);

    await vi.advanceTimersByTimeAsync(GOOD_MS);
    line().end();
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(open).toHaveBeenCalledTimes(5);
  });

  it("waits for as long as a busy server asks", async () => {
    const { open } = setup([busy(40)]);
    await vi.advanceTimersByTimeAsync(39_999);
    expect(open).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("does not wait on when the computer is back on the network", async () => {
    const down = () => new TypeError("offline");
    const { open } = setup([down(), down(), down(), down()]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(open).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new Event("online"));
    await settle();
    expect(open).toHaveBeenCalledTimes(4);
    // That was a fourth failure: eight seconds. The four that were running when
    // the network came back are gone with it, and cause no try in between.
    await vi.advanceTimersByTimeAsync(7_999);
    expect(open).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(5);
  });
});

describe("keepConnected, when the network is back", () => {
  it("does not trust the line of before, which has not broken yet", async () => {
    const { open, signals, onOpen, onClose } = setup();
    await settle();
    window.dispatchEvent(new Event("online"));
    expect(must(signals[0]).aborted).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    await settle();
    expect(open).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledTimes(2);
    // The old one asks for no other line when it ends.
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(open).toHaveBeenCalledTimes(2);
    expect(must(signals[1]).aborted).toBe(false);
  });
});

describe("keepConnected, in a tab nobody looks at", () => {
  it("gives the line up after a moment, and opens a new one when somebody looks again", async () => {
    const { open, signals } = setup();
    await settle();
    look("hidden");
    await vi.advanceTimersByTimeAsync(HIDDEN_MS - 1);
    expect(must(signals[0]).aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(must(signals[0]).aborted).toBe(true);
    // Nobody looks, so nothing is tried either.
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS * 2);
    expect(open).toHaveBeenCalledOnce();

    look("visible");
    await settle();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("opens one, at once, when somebody looks again just as it was given up", async () => {
    const { open, signals } = setup();
    await settle();
    look("hidden");
    await vi.advanceTimersByTimeAsync(HIDDEN_MS);
    look("visible");
    await settle();
    expect(open).toHaveBeenCalledTimes(2);
    // The line that was given up ends now, and asks for no other one.
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(open).toHaveBeenCalledTimes(2);
    expect(must(signals[1]).aborted).toBe(false);
  });

  it("opens one when somebody looks again after it broke behind them", async () => {
    const { line, open } = setup();
    await settle();
    look("hidden");
    line().end();
    // The wait is over before the tab would have given the line up.
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS * 2);
    expect(open).toHaveBeenCalledOnce();
    look("visible");
    await settle();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("opens one, at once, when somebody comes back to a tab that was waiting", async () => {
    const { open } = setup([busy(40)]);
    await settle();
    look("hidden");
    await vi.advanceTimersByTimeAsync(HIDDEN_MS);
    look("visible");
    await settle();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("keeps the line when somebody only looked away", async () => {
    const { open, signals } = setup();
    await settle();
    look("hidden");
    await vi.advanceTimersByTimeAsync(HIDDEN_MS - 1);
    look("visible");
    await vi.advanceTimersByTimeAsync(HIDDEN_MS);
    expect(must(signals[0]).aborted).toBe(false);
    expect(open).toHaveBeenCalledOnce();
  });

  it("does not open one in a tab that starts behind another", async () => {
    visibility = "hidden";
    const { open } = setup();
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(open).not.toHaveBeenCalled();
    look("visible");
    await settle();
    expect(open).toHaveBeenCalledOnce();
  });

  it("keeps to the wait a busy server asked for", async () => {
    const { open } = setup([busy(40)]);
    await settle();
    look("hidden");
    await vi.advanceTimersByTimeAsync(1_000);
    look("visible");
    await settle();
    expect(open).toHaveBeenCalledOnce();
  });
});

describe("keepConnected, in front of nobody", () => {
  /** Half an hour in which the server gives its signs of life and nobody touches the page. */
  async function leaveAlone({ line }: ReturnType<typeof setup>) {
    for (let minute = 0; minute < 30; minute += 1) {
      line().say(": still here\n\n");
      await vi.advanceTimersByTimeAsync(60_000);
    }
  }

  it("keeps the line that is open, and opens no other one when it ends", async () => {
    const page = setup();
    await settle();
    await leaveAlone(page);
    expect(must(page.signals[0]).aborted).toBe(false);
    page.line().end();
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS * 60);
    expect(page.open).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("opens one at once when somebody is back", async () => {
    const page = setup();
    await settle();
    await leaveAlone(page);
    page.line().end();
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    use();
    await settle();
    expect(page.open).toHaveBeenCalledTimes(2);
    expect(page.onOpen).toHaveBeenCalledTimes(2);
    // One line, however much they do.
    use();
    await settle();
    expect(page.open).toHaveBeenCalledTimes(2);
  });

  it("does not take a dead line for a living one when somebody is back", async () => {
    const { open, signals } = setup();
    await settle();
    // The computer slept, and has just woken up under their hand.
    vi.setSystemTime(Date.now() + 31 * 60_000);
    use();
    expect(must(signals[0]).aborted).toBe(true);
    await settle();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("does not try when the network is back and they are not", async () => {
    const page = setup();
    await settle();
    await leaveAlone(page);
    page.line().end();
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    window.dispatchEvent(new Event("online"));
    await settle();
    expect(page.open).toHaveBeenCalledOnce();
  });
});

describe("the way to stop", () => {
  it("ends the line, and nothing opens after it", async () => {
    const { open, stop, signals, line, onChange } = setup();
    await settle();
    stop();
    expect(must(signals[0]).aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    look("hidden");
    look("visible");
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(open).toHaveBeenCalledOnce();
    // Nor when somebody comes back to a page that has rested.
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS * 30);
    use();
    await settle();
    expect(open).toHaveBeenCalledOnce();
    expect(line(0).cancelled).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("ends a wait, too", async () => {
    const { open, stop } = setup([new TypeError("nobody answers")]);
    await settle();
    stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(open).toHaveBeenCalledOnce();
  });

  it("leaves nothing behind in a tab that somebody has just left", async () => {
    const { stop } = setup();
    await settle();
    look("hidden");
    stop();
    await settle();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends a line that is still on its way", async () => {
    const { signals, stop, onOpen } = setup();
    stop();
    expect(must(signals[0]).aborted).toBe(true);
    await settle();
    // Nobody is told of a line that nobody wants any more.
    expect(onOpen).not.toHaveBeenCalled();
  });
});
