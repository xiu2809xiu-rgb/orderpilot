/** A hand at work: the pointer, a key, the wheel or a finger. */
export const HANDS = [
  "pointermove",
  "pointerdown",
  "keydown",
  "wheel",
  "touchmove",
] as const;

/** A screen reader keeps its keys to itself. These show that somebody uses one. */
const SIGNS = [...HANDS, "click", "focusin"] as const;

/** After this long without a sign nobody is taken to be there any more. */
export const REST_AFTER_MS = 30 * 60_000;
/** How soon it is noticed that somebody has left. Their return is noticed at once. */
const LOOK_EVERY_MS = 60_000;

const listeners = new Set<() => void>();
let lastSign = Date.now();
let wasHere = isHere();

/**
 * Whether somebody is at this tab: it is in front, and it was used in the last
 * half hour. A page that nobody is at asks the server for nothing by itself, so
 * that the database behind it can go to sleep (ADR 0112).
 */
export function isHere(): boolean {
  return isInFront() && Date.now() - lastSign < REST_AFTER_MS;
}

/** Whether the tab is in front and nobody has used it for so long that it has stopped updating. */
export function isResting(): boolean {
  return isInFront() && !isHere();
}

/** Calls the listener each time somebody leaves the tab, and each time they are back. */
export function onPresence(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isInFront(): boolean {
  return document.visibilityState !== "hidden";
}

function look(): void {
  if (isHere() === wasHere) return;
  wasHere = !wasHere;
  for (const listener of listeners) listener();
}

function onSign(): void {
  // First whether they had left, or nobody would hear that they are back.
  look();
  lastSign = Date.now();
  look();
}

for (const sign of SIGNS) {
  window.addEventListener(sign, onSign, { capture: true, passive: true });
}
// A tab that comes to the front has somebody who looks at it.
document.addEventListener("visibilitychange", onSign);
setInterval(look, LOOK_EVERY_MS);
