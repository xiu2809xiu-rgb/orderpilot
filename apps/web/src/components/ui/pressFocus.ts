import type { MouseEvent } from "react";

/**
 * For a press after which a script moves the keyboard's place: on a tab, which
 * takes it itself (Radix does it for Safari), and on the button of a select or
 * a menu, which hands it to a row. A browser cannot tell that from the Tab key.
 * Whenever nothing had the place before, or a panel that a script had focused,
 * Chromium drew the keyboard's ring around a tab pressed with a mouse or a
 * finger, and around every row of an open menu that the mouse passed. This
 * takes the place first and says that no ring is wanted for it. The keys still
 * show theirs.
 */
export function focusByPress(event: MouseEvent<HTMLElement>): void {
  // A press that opens the browser's own menu chooses and opens nothing.
  if (event.button === 0 && !event.ctrlKey) {
    event.currentTarget.focus({ focusVisible: false });
  }
}
