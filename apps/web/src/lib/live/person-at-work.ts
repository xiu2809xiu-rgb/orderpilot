import { dialogIsOpen } from "@/app/shell/shortcuts";
import { anyFormDirty } from "@/lib/dirty-forms";
import { HANDS } from "@/lib/presence";

/** The pointer or a key was used within this time: a press may be on its way. */
export const STILL_MS = 1_000;
/** A hand that never rests holds a list back for this long and no longer. */
export const LONGEST_MS = 10_000;

export interface PersonAtWork {
  /** Whether a list that changed now would change under somebody's hands. */
  busy: () => boolean;
  stop: () => void;
}

/**
 * Notices when a person is in the middle of something: unsaved changes, an open
 * dialog or menu, or a pointer on its way to a row. A list waits for them, so
 * that no row moves away under a press.
 */
export function watchPerson(): PersonAtWork {
  let last = Number.NEGATIVE_INFINITY;
  let since = Number.NEGATIVE_INFINITY;
  const onHand = () => {
    const now = performance.now();
    if (now - last >= STILL_MS) since = now;
    last = now;
  };
  for (const hand of HANDS) {
    window.addEventListener(hand, onHand, { capture: true, passive: true });
  }
  return {
    busy: () => {
      const now = performance.now();
      const moving = now - last < STILL_MS && now - since < LONGEST_MS;
      return moving || anyFormDirty() || dialogIsOpen();
    },
    stop: () => {
      for (const hand of HANDS) {
        window.removeEventListener(hand, onHand, { capture: true });
      }
    },
  };
}
