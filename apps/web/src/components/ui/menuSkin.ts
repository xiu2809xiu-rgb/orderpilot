/**
 * The look of every menu that floats over the page, in strings of their own so
 * that a select, a menu of actions and a search list cannot drift apart: a card
 * with round corners, in and out in 150 ms.
 */
export const MENU_CARD =
  "z-50 rounded-(--radius-card) border bg-popover text-popover-foreground shadow-md data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95";

/** The gap a menu keeps to the window's edge, in pixels: the top bar's own, so on a phone the two line up. */
export const MENU_EDGE = 12;

/** The room round the rows. The card's 16 px less these 6 are the rows' own 10. */
export const MENU_PAD = "p-1.5";

/**
 * One row: 36 px high for a mouse and 44 px for a finger, as the warehouse
 * tablets need. What a row says when it is lit is the business of each menu,
 * because a select and a menu of actions move the keyboard to the row and a
 * search list keeps it in its field.
 */
export const MENU_ROW =
  "relative flex min-h-9 cursor-default items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm outline-hidden select-none pointer-coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

/**
 * A row that holds the keyboard. The tint is what a list's row takes under the
 * pointer; it is too faint to find by itself, so the keyboard draws a line
 * round the row as well. A row that a mouse or a finger lit has no line, which
 * the browser alone does not get right (lib/pointing.ts).
 */
export const MENU_ROW_FOCUS =
  "focus:bg-(--dx-hover-bg) not-in-data-pointing:focus-visible:inset-ring-2 focus-visible:inset-ring-ring data-[disabled]:pointer-events-none data-[disabled]:opacity-50";
