import { expect, type Locator, type Page } from "@playwright/test";

/** A button that is held to confirm counts after a second. This is a little more. */
const HELD_MS = 1_100;

/** Two presses within half a second count as one. This is a little more. */
export const APART_MS = 600;

/**
 * The button in `part` that is held to confirm, once it says `words`. What it
 * says changes with each press, so it is found by what it is.
 */
export async function holdButton(
  part: Page | Locator,
  words: string,
): Promise<Locator> {
  const button = part.locator("[data-hold]");
  await expect(button).toHaveAccessibleName(words);
  return button;
}

/** Confirms with the mouse: holds the button, and lets go. */
export async function holdDown(button: Locator): Promise<void> {
  await button.click({ delay: HELD_MS });
}

/** Confirms the other way: one press, and another one. */
export async function pressTwice(button: Locator): Promise<void> {
  await button.click();
  await button.page().waitForTimeout(APART_MS);
  await button.click();
}

/**
 * Notes what the button stands at, each time that changes. What it gives reads
 * the notes, and empties them.
 */
export async function stagesOf(
  button: Locator,
): Promise<() => Promise<string[]>> {
  const notes = await button.evaluateHandle((el) => {
    const stages: string[] = [];
    new MutationObserver(() => {
      const now = el.getAttribute("data-hold") ?? "none";
      if (stages.at(-1) !== now) stages.push(now);
    }).observe(el, { attributeFilter: ["data-hold"] });
    return stages;
  });
  return () => notes.evaluate((stages) => stages.splice(0));
}

/** What a frame shows of the fill behind the words of the button. */
export interface FillFrame {
  readonly stage: string;
  /** The time of the frame, on the clock of the page's movements, in ms. */
  readonly at: number;
  /** How much of the button it covers, from 0 to 1. */
  readonly covers: number;
  readonly opacity: number;
}

/** Notes every frame in which the button is not at rest. What it gives reads the notes. */
export async function watchFill(
  button: Locator,
): Promise<() => Promise<FillFrame[]>> {
  const notes = await button.evaluateHandle((el) => {
    const frames: FillFrame[] = [];
    const fill = el.querySelector(".hold-fill");
    if (!fill) throw new Error("The button has no fill.");
    const look = () => {
      const stage = el.getAttribute("data-hold") ?? "none";
      const { transform, opacity } = getComputedStyle(fill);
      if (stage !== "rest")
        frames.push({
          stage,
          at: Number(document.timeline.currentTime),
          covers: new DOMMatrixReadOnly(transform).a,
          opacity: Number(opacity),
        });
      requestAnimationFrame(look);
    };
    look();
    return frames;
  });
  return () => notes.jsonValue();
}
