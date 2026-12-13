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

/**
 * Text whose horizontal scale and vertical scale differ by more than this many
 * times, either way, is squeezed out of shape. A person still reads letters at
 * half their width (a condensed face set at `Tz 50` is common), and the
 * narrowest honest faces stay well inside four times.
 */
export const MAX_STRETCH = 4;

/**
 * Under this share of the font size of advance for each visible character, the
 * letters lie on one another. The narrowest letters of ordinary faces (l, i, a
 * full stop) are about a fifth of their size wide, so a tenth is half of that.
 */
export const MIN_ADVANCE = 0.1;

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
  /** The length of the first column of the item's transform: how far a letter is stretched along the line. */
  readonly horizontalScale: number;
  /** The length of the second column: how tall a letter is drawn. */
  readonly verticalScale: number;
  /** How far the item's text advances along the line, in the same units as the font size. */
  readonly advance: number;
  /** The characters a person could see: not white space, not a combining mark, not an unseen one. */
  readonly visibleCharacters: number;
  /**
   * The same two facts read glyph by glyph from the page's text state: the most
   * any visible glyph is stretched out of shape (1 or more), and the least one
   * advances, in font sizes. They matter when pdf.js joined a
   * squeezed piece into plain text, because the item's own facts then average
   * the two. Left out, the rules rest on the item alone.
   */
  readonly glyphStretch?: number;
  readonly glyphStep?: number | null;
  /**
   * What was painted before the text, so that white text on a dark band is not
   * called hidden. Left out, nothing is known of the page beneath the text.
   */
  readonly backdrop?: Backdrop;
}

/** Code points of a text that a person can see. A mark or an unseen one adds no width of its own. */
export function visibleCharactersOf(text: string): number {
  let count = 0;
  for (const character of text) {
    if (!/[\s\p{M}\p{C}]/u.test(character)) count += 1;
  }
  return count;
}

/**
 * Letters stretched out of shape, or laid on one another: a thin mark on the
 * page. Either fact is enough for the item or for any one glyph in it.
 */
function isSqueezed(facts: PaintFacts): boolean {
  if (facts.visibleCharacters === 0) return false;
  const { horizontalScale: along, verticalScale: up } = facts;
  const outOfShape =
    along * MAX_STRETCH < up ||
    up * MAX_STRETCH < along ||
    (facts.glyphStretch ?? 1) > MAX_STRETCH;
  const onOneAnother =
    facts.advance < MIN_ADVANCE * facts.fontSize * facts.visibleCharacters ||
    (facts.glyphStep ?? Number.POSITIVE_INFINITY) < MIN_ADVANCE;
  return outOfShape || onOneAnother;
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
 * Text squeezed to a sliver (`squeezed_text`) keeps its height and loses its
 * width, by `Tz`, by the text matrix or by negative character spacing, so on the
 * page it is a thin mark. Two facts say so: its letters are stretched out of
 * shape, or they advance less than a tenth of the font size each. A third sign,
 * letters that start inside the one before, is read from a row of items and is
 * the indexer's (pdf.js gives a piece with strong negative spacing as one item
 * for each glyph, and each looks plain alone).
 *
 * Known gaps, on purpose: text covered by a shape painted after it, text
 * clipped away by a clipping path, text in the colour of what lies beneath it
 * when that colour is not white (black on a black band), text whose font
 * claims a smaller box than its glyphs fill (the box comes from the font's own
 * ascent, descent and widths), and a colour set through a pattern or a shading
 * (which reads as an unreadable colour, so it never counts as a background).
 * Text squeezed to between a quarter and the full width is also let through,
 * as is a squeezed piece of thin letters alone behind plain text.
 *
 * The third sign is read only from horizontal rows, so text turned by more than
 * about 2 degrees is judged by its own item and glyph facts alone, and a letter
 * wide enough to stay above them gets only `rotated`. A piece that pdf.js
 * joins to the plain text before it (a gap under about half the font size) is
 * caught by its glyphs (`glyphStretch`, `glyphStep`), and the whole joined item
 * is then flagged, the plain words with it: pdf.js leaves no way to tell them
 * apart. The glyphs are matched to the item by their characters, not by their
 * place, so a plain copy painted off the crop box can stand in for them (ADR
 * 0076).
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
  if (isSqueezed(facts)) reasons.push("squeezed_text");
  return reasons;
}
