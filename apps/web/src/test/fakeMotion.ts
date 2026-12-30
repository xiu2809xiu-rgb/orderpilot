import { onTestFinished, vi } from "vitest";

/** One animation a component has started. */
export interface FakeRun {
  entry: Element;
  first: Keyframe;
  last: Keyframe;
  options: KeyframeAnimationOptions;
  cancelled: boolean;
  /** How far it has come, from 0 to 1, and null once it is over. */
  progress: number | null;
  /** Lets it run to its end. */
  finish: () => void;
}

/**
 * jsdom lays nothing out and animates nothing. With this every element stands
 * 10 px under the one before it in the page and 7 px from its left edge, 100 px
 * wide and 36 px high, and every animation is noted, so a test sees where a
 * thing sets off and says when it arrives. Returns the runs so far. All of it
 * goes when the test ends, also when it fails.
 */
export function fakeMotion(): FakeRun[] {
  const runs: FakeRun[] = [];
  const boxes = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      const at = [...document.querySelectorAll("*")].indexOf(this);
      return at < 0 ? new DOMRect() : new DOMRect(7, at * 10, 100, 36);
    });
  Element.prototype.animate = function (this: Element, frames, options) {
    const ends: (() => void)[] = [];
    const run: FakeRun = {
      entry: this,
      first: (frames as Keyframe[])[0] ?? {},
      last: (frames as Keyframe[]).at(-1) ?? {},
      options: options as KeyframeAnimationOptions,
      cancelled: false,
      progress: 0,
      finish: () => {
        run.progress = null;
        for (const end of ends) end();
      },
    };
    runs.push(run);
    return {
      cancel: () => {
        run.cancelled = true;
      },
      addEventListener: (_type: string, listener: () => void) => {
        ends.push(listener);
      },
      effect: { getComputedTiming: () => ({ progress: run.progress }) },
    } as unknown as Animation;
  };
  onTestFinished(() => {
    boxes.mockRestore();
    Reflect.deleteProperty(Element.prototype, "animate");
  });
  return runs;
}
