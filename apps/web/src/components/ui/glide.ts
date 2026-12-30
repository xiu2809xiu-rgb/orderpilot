import { prefersReducedMotion } from "@/components/kit/env";
import { tokenSpring } from "@/components/kit/spring";
import "./glide.css";

type Place = Pick<DOMRect, "left" | "top" | "width" | "height">;

/** A highlight on its way to an entry. */
interface Way {
  to: HTMLElement;
  /** Where it set off, measured from the entry it goes to. */
  from: Place;
  motions: readonly Animation[];
}

/** Where the highlight is by now, in the window. */
function placeNow({ to, from, motions }: Way): Place {
  const end = to.getBoundingClientRect();
  const left = 1 - (motions[0]?.effect?.getComputedTiming().progress ?? 1);
  return {
    left: end.left + from.left * left,
    top: end.top + from.top * left,
    width: end.width + (from.width - end.width) * left,
    height: end.height + (from.height - end.height) * left,
  };
}

/**
 * Lets an entry's own ground come or go at once. Its fade would show the
 * highlight twice where it sets off, and leave a gap where it arrives.
 */
function atOnce(entry: HTMLElement): void {
  entry.dataset.glide = "still";
  // Read, so that the browser takes the change in while no fade is allowed.
  getComputedStyle(entry).getPropertyValue("background-color");
  delete entry.dataset.glide;
}

/**
 * Lets the highlight of a strip of tabs or links glide from the entry a person
 * leaves to the one they pick. `attribute` marks the current entry, and
 * `value` is what it says there: `aria-current` and "page", for example.
 *
 * At rest every entry keeps its own look, so nothing depends on this. On the
 * way the entry that is picked draws the highlight, starting where the last one
 * had it, so it ends exactly where that entry stands, also when the strip
 * scrolls or a count comes in meanwhile. A second pick sets off from where the
 * highlight is by then. Under reduced motion there is no way, only the change.
 *
 * Returns what ends the watch.
 */
export function watchGlide(
  strip: HTMLElement,
  attribute: string,
  value: string,
): () => void {
  let way: Way | null = null;

  const arrive = () => {
    if (!way) return;
    const { to, motions } = way;
    way = null;
    for (const motion of motions) motion.cancel();
    atOnce(to);
  };

  const setOff = (left: HTMLElement, to: HTMLElement) => {
    const start =
      way?.to === left ? placeNow(way) : left.getBoundingClientRect();
    arrive();
    atOnce(left);
    const end = to.getBoundingClientRect();
    // One of them is not drawn, or this is a browser without animations (the test runner).
    if (start.width === 0 || end.width === 0 || !("animate" in to)) return;
    const from = {
      left: start.left - end.left,
      top: start.top - end.top,
      width: start.width,
      height: start.height,
    };
    // First, because a browser animates a pseudo-element only once it is there.
    to.dataset.glide = "on";
    const { css: easing, ms: duration } = tokenSpring();
    // Only where it sets off: a keyframe alone would count as the end, and the
    // end is wherever the entry stands by then.
    const run = (first: Keyframe) =>
      to.animate([{ ...first, offset: 0 }], {
        pseudoElement: "::before",
        duration,
        easing,
      });
    // Two, because a browser can carry the first one out without the page,
    // which may be busy drawing what the pick asked for.
    const motions = [
      run({ translate: `${String(from.left)}px ${String(from.top)}px` }),
      run({
        width: `${String(from.width)}px`,
        height: `${String(from.height)}px`,
      }),
    ];
    way = { to, from, motions };
    motions[0]?.addEventListener("finish", () => {
      if (way?.motions === motions) arrive();
    });
  };

  const watcher = new MutationObserver((records) => {
    const left = records.find((record) => record.oldValue === value)?.target;
    const to = strip.querySelector<HTMLElement>(`[${attribute}="${value}"]`);
    if (!to || !(left instanceof HTMLElement) || left === to) return;
    if (prefersReducedMotion()) return;
    setOff(left, to);
  });
  watcher.observe(strip, {
    subtree: true,
    attributeFilter: [attribute],
    attributeOldValue: true,
  });
  strip.dataset.glides = "";
  return () => {
    watcher.disconnect();
    arrive();
    delete strip.dataset.glides;
  };
}
