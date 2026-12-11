import {
  backgroundOf,
  isBackedBy,
  type Backdrop,
} from "./background-behind.js";
import type { Box, HiddenReason } from "./text-layer.js";

/** Under this many points a person cannot read text on a page. */
export const TINY_TEXT_POINTS = 4;

/** A colour whose three channels are all at least this (of 255) reads as white on white paper. */
const NEAR_WHITE_CHANNEL = 240;

/** Under this share of its box inside the page, text counts as off the page. */
const MIN_VISIBLE_SHARE = 0.5;

/** What the rules look at: facts about one piece of text, nothing about its words. */
export interface PaintFacts {
  readonly fontSize: number;
  /** Every distinct #rrggbb the text was painted in. One of them near white is enough. */
  readonly fills: readonly string[];
  /** Some of the text was painted in an invisible render mode. */
  readonly invisible: boolean;
  /** How the text was painted could not be found out. */
  readonly unmatched: boolean;
  /** The item's box as fractions of the page (it may reach outside 0 to 1). */
  readonly box: Box;
  /**
   * What was painted before the text, so that white text on a dark band is not
   * called hidden. Left out, nothing is known of the page beneath the text.
   */
  readonly backdrop?: Backdrop;
}

function isNearWhite(fill: string): boolean {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(fill);
  if (match === null) return false;
  return match
    .slice(1, 4)
    .every((channel) => parseInt(channel, 16) >= NEAR_WHITE_CHANNEL);
}

/** The share of a box (fractions of a page) that lies inside the page. 0 for a box with no area. */
export function visibleShare(box: Box): number {
  const [x, y, w, h] = box;
  if (w <= 0 || h <= 0) return 0;
  const inside =
    Math.max(0, Math.min(x + w, 1) - Math.max(x, 0)) *
    Math.max(0, Math.min(y + h, 1) - Math.max(y, 0));
  return inside / (w * h);
}

/**
 * Why a piece of text may be one nobody can see. It is flagged and kept: a
 * person's eye is the control the review screen relies on, so a value no one
 * can see must never look certain.
 *
 * A piece of text whose paint could not be found out is flagged too
 * (`unverified_colour`): not knowing is not the same as being seen.
 *
 * White text is not hidden when a plainly painted background that contrasts
 * with it at 3:1 lies behind at least 90% of its box (`hasBackground`); white
 * text with nothing darker provably beneath it is.
 *
 * Known gaps, on purpose: text covered by a shape painted after it, text
 * clipped away by a clipping path, text in the colour of what lies beneath it
 * when that colour is not white (black on a black band), text whose font
 * claims a smaller box than its glyphs fill (the box comes from the font's own
 * ascent, descent and widths), and a colour set through a pattern or a shading
 * (which reads as an unreadable colour, so it never counts as a background).
 */
export function hiddenReasonsOf(facts: PaintFacts): HiddenReason[] {
  const reasons: HiddenReason[] = [];
  const { backdrop } = facts;
  // One sweep for the item, however many colours it holds: a sweep costs more
  // than the colour test, and a hostile file can give an item many colours.
  const background = backdrop === undefined ? null : backgroundOf(backdrop);
  const bare = (fill: string): boolean =>
    isNearWhite(fill) &&
    (backdrop === undefined || !isBackedBy(fill, background));
  if (facts.fills.some(bare)) reasons.push("white_text");
  if (facts.fontSize < TINY_TEXT_POINTS) reasons.push("tiny_text");
  if (visibleShare(facts.box) < MIN_VISIBLE_SHARE) reasons.push("off_page");
  if (facts.invisible) reasons.push("invisible_mode");
  if (facts.unmatched) reasons.push("unverified_colour");
  return reasons;
}
