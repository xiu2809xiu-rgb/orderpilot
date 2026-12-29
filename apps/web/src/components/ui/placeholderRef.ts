import { deferredModule } from "@/lib/deferred";

/**
 * What lets a placeholder melt into the words it stands for (melt.ts). A chunk
 * of its own, which the shell asks for once the browser is idle: placeholders
 * are in the entry bundle, and without it the words are there at once.
 */
export const melt = deferredModule(() => import("./melt"));

/** The blocks that stand for what is still to come, and since when. */
const standing = new Map<HTMLElement, number>();

/** A ref for every block of a placeholder, so that it melts when it goes. */
export function placeholderRef(
  block: HTMLElement | null,
): (() => void) | undefined {
  if (!block) return;
  standing.set(block, performance.now());
  return () => {
    melt.current()?.meltWhatGoes(standing);
    standing.delete(block);
  };
}
