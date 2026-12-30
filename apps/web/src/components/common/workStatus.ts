import type { ReactNode } from "react";
import { create } from "zustand";

/** Work that ends sooner needs no word: the message about its end would talk over it. */
const SAY_AFTER_MS = 500;

interface WorkStatus {
  /** How much of what a person started has been running for long enough to say so. */
  slow: number;
  /** What shows how far long work has got, drawn by whoever runs it (longWork.ts). */
  cards: ReadonlyMap<number, ReactNode>;
}

export const useWorkStatus = create<WorkStatus>()(() => ({
  slow: 0,
  cards: new Map(),
}));

const add = (count: number) => {
  useWorkStatus.setState(({ slow }) => ({ slow: slow + count }));
};

/**
 * Tells a screen reader that something is being worked on, if it takes a while:
 * the ring in a button is for the eye alone. The Toaster holds the words.
 * Returns what ends it.
 */
export function sayWorking(): () => void {
  let said = false;
  const timer = setTimeout(() => {
    said = true;
    add(1);
  }, SAY_AFTER_MS);
  return () => {
    clearTimeout(timer);
    if (said) add(-1);
  };
}
