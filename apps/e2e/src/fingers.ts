import type { Page } from "@playwright/test";

/** One finger: where it comes down on the screen, and how far it moves before it lifts, in px. */
export interface Finger {
  readonly from: { readonly x: number; readonly y: number };
  readonly by: { readonly x?: number; readonly y?: number };
}

/** In how many steps a finger moves, and how long each takes, in seconds. */
const STEPS = 10;
const STEP_S = 0.016;

/** How long a finger rests before it lifts, in seconds, so that nothing swings on after it. */
const REST_S = 0.5;

/**
 * Moves fingers over the screen, all at the same time, and lifts them. The
 * browser makes a scroll or a pinch of it, as on a phone. Each touch says its
 * own time, the last one now, so nobody waits for it here.
 * (`Input.synthesizeScrollGesture` would be shorter, but it moves nothing in a
 * page that stands in for a phone.)
 */
export async function moveFingers(
  page: Page,
  ...fingers: readonly Finger[]
): Promise<void> {
  const screen = await page.context().newCDPSession(page);
  let timestamp = Date.now() / 1000 - (STEPS + 2) * STEP_S - REST_S;
  const at = (part: number) =>
    fingers.map(({ from, by }, id) => ({
      id,
      x: from.x + (by.x ?? 0) * part,
      y: from.y + (by.y ?? 0) * part,
    }));
  const touch = async (
    type: "touchStart" | "touchMove" | "touchEnd",
    touchPoints: ReturnType<typeof at>,
  ) => {
    await screen.send("Input.dispatchTouchEvent", {
      type,
      touchPoints,
      timestamp,
    });
    timestamp += STEP_S;
  };

  await touch("touchStart", at(0));
  for (let step = 1; step <= STEPS; step += 1) {
    await touch("touchMove", at(step / STEPS));
  }
  timestamp += REST_S;
  await touch("touchMove", at(1));
  await touch("touchEnd", []);
  // The browser scrolls by itself, and the page is told with its next frame.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
}
