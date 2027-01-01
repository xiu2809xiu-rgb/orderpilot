import { useState } from "react";

/**
 * Whether words have changed since they were first there, from the first drawing
 * on that shows the change. Null is for words that are still on their way. A
 * part of the page that is read out by itself needs to know it: what stands
 * there from the start is no news, and a change that something else tells is
 * heard twice.
 */
export function useHasChanged(words: string | null): boolean {
  const [seen, setSeen] = useState({ words, changed: false });
  if (words !== null && words !== seen.words) {
    setSeen({ words, changed: seen.words !== null });
  }
  return seen.changed;
}
