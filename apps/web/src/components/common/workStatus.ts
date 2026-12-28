import { create } from "zustand";

/** Work that ends sooner needs no word: the message about its end would talk over it. */
const SAY_AFTER_MS = 500;

/** How much of what a person started has been running for long enough to say so. */
export const useWorkStatus = create<{ slow: number }>()(() => ({ slow: 0 }));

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
