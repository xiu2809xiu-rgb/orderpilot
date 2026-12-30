import { onTestFinished, vi } from "vitest";
import { held } from "./held";

/**
 * Keeps back what the app does after exactly this many milliseconds, until the
 * function it gives is called. It is for a state that ends by itself, such as
 * the picture of a pill that fades: on a busy machine it could be over before
 * the test has looked. Every other timer runs as it always does. A test in
 * which nothing waited that long fails, because the app has another time now.
 */
export function holdTimers(ms: number): () => void {
  const start = globalThis.setTimeout;
  const stop = globalThis.clearTimeout;
  const { promise, release } = held();
  const dropped = new Set<unknown>();
  let kept = 0;

  const starting = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    run: (...given: unknown[]) => void,
    after?: number,
    ...given: unknown[]
  ) => {
    if (after !== ms) return start(run, after, ...given);
    kept += 1;
    const id = start(() => {
      void promise.then(() => {
        if (!dropped.has(id)) run(...given);
      });
    }, ms);
    return id;
  }) as typeof setTimeout);
  const stopping = vi
    .spyOn(globalThis, "clearTimeout")
    .mockImplementation((id) => {
      dropped.add(id);
      stop(id);
    });

  onTestFinished(() => {
    starting.mockRestore();
    stopping.mockRestore();
    if (kept === 0) throw new Error(`Nothing waited ${String(ms)} ms`);
  });
  return release;
}
