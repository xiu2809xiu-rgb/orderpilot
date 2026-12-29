import { act, render } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProgress, type Progress } from "./useProgress";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

/** A stand-in for a button, which notes everything that reaches the screen. */
function shown(first: { working: boolean; failed?: boolean }) {
  const seen: Progress[] = [];
  function Button({ working, failed }: typeof first) {
    const progress = useProgress(working, failed);
    useLayoutEffect(() => {
      seen.push(progress);
    });
    return null;
  }
  const view = render(<Button {...first} />);
  return {
    seen,
    last: () => seen.at(-1),
    become: (next: typeof first) => {
      view.rerender(<Button {...next} />);
    },
    unmount: view.unmount,
  };
}

describe("what a button shows of its work", () => {
  it("goes from working to done with nothing in between, and rests after 1.2 seconds", () => {
    const button = shown({ working: false });
    expect(button.seen).toEqual(["idle"]);
    button.become({ working: true });
    button.become({ working: false });
    expect(button.seen).toEqual(["idle", "working", "done"]);

    wait(1_199);
    expect(button.last()).toBe("done");
    wait(1);
    expect(button.last()).toBe("idle");
  });

  it("shows no tick when it failed", () => {
    const button = shown({ working: true });
    button.become({ working: false, failed: true });
    expect(button.seen).toEqual(["working", "idle"]);
    wait(2_000);
    expect(button.last()).toBe("idle");
  });

  it("shows no tick either when the failure is put away soon after", () => {
    const button = shown({ working: true });
    button.become({ working: false, failed: true });
    button.become({ working: false, failed: false });
    expect(button.last()).toBe("idle");
  });

  it("lets the tick stand its whole time, however long the work took", () => {
    const button = shown({ working: false });
    button.become({ working: true });
    wait(1_000);
    button.become({ working: false });
    wait(1_199);
    expect(button.last()).toBe("done");
  });

  it("shows the ring again when it starts once more, and the next tick stands its whole time", () => {
    const button = shown({ working: true });
    button.become({ working: false });
    wait(1_000);
    button.become({ working: true });
    expect(button.last()).toBe("working");
    wait(1_000);
    expect(button.last()).toBe("working");
    button.become({ working: false });
    wait(1_100);
    expect(button.last()).toBe("done");
    wait(100);
    expect(button.last()).toBe("idle");
  });

  it("leaves no timer behind when the button goes away during the tick", () => {
    const button = shown({ working: true });
    button.become({ working: false });
    expect(vi.getTimerCount()).toBe(1);
    button.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
