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
  /** #rrggbb, or null when unknown or mixed. */
  readonly fill: string | null;
  readonly invisible: boolean;
  /** The item's box as fractions of the page (it may reach outside 0 to 1). */
  readonly box: Box;
}

function isNearWhite(fill: string | null): boolean {
  if (fill === null) return false;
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
 * Known gaps, on purpose: text under a painted shape, text the same colour as
 * a coloured background (white on a dark band is flagged too), a clipping path,
 * and a colour set through a pattern or a shading.
 */
export function hiddenReasonsOf(facts: PaintFacts): HiddenReason[] {
  const reasons: HiddenReason[] = [];
  if (isNearWhite(facts.fill)) reasons.push("white_text");
  if (facts.fontSize < TINY_TEXT_POINTS) reasons.push("tiny_text");
  if (visibleShare(facts.box) < MIN_VISIBLE_SHARE) reasons.push("off_page");
  if (facts.invisible) reasons.push("invisible_mode");
  return reasons;
}
