import { useState } from "react";

/**
 * Whether something is waited for the first time: true for as long as what
 * loads from the start has not loaded, and never again after that. A list that
 * turns to its next page keeps its head and its foot in sight.
 */
export function useFirstWait(loading: boolean): boolean {
  const [waiting, setWaiting] = useState(loading);
  // Set while drawing, not in an effect: what was held back comes in the same
  // step as what it waited for.
  if (waiting && !loading) setWaiting(false);
  return waiting && loading;
}
