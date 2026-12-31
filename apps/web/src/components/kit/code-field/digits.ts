import { CODE_LENGTH } from "./codeFieldMotion";

/** Digits only, the first six: what typing, pasting and an autofill all reduce to. */
export function sanitizeDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

/**
 * The cell the caret is in: the number of digits before it, with the last
 * cell as the limit. A caret after the sixth digit still rests on the sixth cell.
 */
export function activeCell(raw: string, caret: number | null): number {
  const before = caret === null ? raw : raw.slice(0, caret);
  return Math.min(sanitizeDigits(before).length, CODE_LENGTH - 1);
}

/**
 * The cell nearest to a pointer, of those a person can choose: each cell with a
 * digit, and the first empty one. `middles` says where the middle of every
 * drawn cell is on the screen, from the first cell to the last.
 */
export function nearestCell(
  x: number,
  middles: readonly number[],
  filled: number,
): number {
  let nearest = 0;
  let distance = Number.POSITIVE_INFINITY;
  middles.slice(0, filled + 1).forEach((middle, cell) => {
    const away = Math.abs(middle - x);
    // Of two that are as near, the later: that is where typing goes on.
    if (away > distance) return;
    nearest = cell;
    distance = away;
  });
  return nearest;
}

/**
 * What the input holds after a keystroke. A digit typed into the middle of a
 * full code makes the browser insert it, which would push the last digit out
 * and give a code nobody typed; it replaces the digit under the caret
 * instead. Typing after the sixth digit, a letter, an autofill and anything
 * that is not one inserted character are left as they came.
 */
export function typedOver(
  value: string,
  raw: string,
  caret: number | null,
): string {
  if (value.length !== CODE_LENGTH || raw.length !== value.length + 1) {
    return raw;
  }
  if (caret === null || caret < 1 || caret > value.length) return raw;
  const typed = raw.charAt(caret - 1);
  const without = raw.slice(0, caret - 1) + raw.slice(caret);
  if (!/^\d$/.test(typed) || without !== value) return raw;
  return value.slice(0, caret - 1) + typed + value.slice(caret);
}
