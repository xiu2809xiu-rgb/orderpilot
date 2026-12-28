import type { MouseEvent } from "react";

/**
 * For the press on a tab, which takes the keyboard's place by script (Radix
 * does it for Safari). A browser cannot tell that from the Tab key: Chromium
 * drew the keyboard's ring around a tab pressed with a mouse or a finger
 * whenever nothing had the place before, or a panel that a script had focused.
 * This takes the place first and says that no ring is wanted for it. The keys
 * still show theirs.
 */
export function focusByPress(event: MouseEvent<HTMLElement>): void {
  // A press that opens the browser's own menu chooses no tab.
  if (event.button === 0 && !event.ctrlKey) {
    event.currentTarget.focus({ focusVisible: false });
  }
}
