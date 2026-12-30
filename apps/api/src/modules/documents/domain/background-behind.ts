/**
 * Is there a plainly painted, darker background behind a piece of light text?
 * White text on a dark band is how a branded document prints its header, so
 * "white" alone does not mean "hidden"; white text with nothing darker beneath
 * it does. This works only on facts the reader gathered, with no I/O, and
 * trusts nothing the reader did not mark as a plain background. It is not a
 * pure function: `backgroundOf` spends from a work budget that the items of a
 * page share, so the same item can get a different answer late on a busy page.
 */

/** [x0, y0, x1, y1] in the page's user space, with x0 <= x1 and y0 <= y1. */
export type UserBox = readonly [number, number, number, number];

/**
 * Something painted on the page, in painting order (`seq` is the index of its
 * operator). A shape the reader could prove plain is a `backing`; any other
 * paint (an image, a stroke, a clipped or see-through shape, a gradient, a form)
 * is kept as a shape that can only cover what lies beneath it, because
 * ignoring it would let a file paint a dark band and then white over it.
 */
export interface PaintedShape {
  readonly seq: number;
  readonly box: UserBox;
  /** The #rrggbb it was filled with, when it was a plain fill. */
  readonly fill: string | null;
  readonly backing: boolean;
}

/** What the text sits on, as far as the reader could tell. */
export interface Backdrop {
  /** The text item's box in user space, before the page's viewport turns it into fractions. */
  readonly box: UserBox;
  /** The painting order of the item's first and last glyph. */
  readonly firstSeq: number;
  readonly lastSeq: number;
  readonly shapes: readonly PaintedShape[];
  /**
   * What is left of the work one page may spend on sweeps like this one. Every
   * item of the page shares one object, and each sweep spends from it. Left
   * out, only the limit of a single item applies.
   */
  readonly work?: WorkBudget;
}

/** A count of cell-by-shape steps still allowed. */
export interface WorkBudget {
  left: number;
}

/** The share of the item's box that a qualifying background must cover. */
export const MIN_BACKGROUND_COVER = 0.9;

/** WCAG 2.2's floor for large text (1.4.3). Headings on a band are large; below it, light on light is unreadable. */
export const MIN_BACKGROUND_CONTRAST = 3;

/** More shapes than this overlap one item: the page is too busy to prove anything about it. */
export const MAX_SHAPES_PER_ITEM = 64;

/**
 * The most steps (cells of the cut box times the shapes tested in each) one
 * item may cost. The cut grows with the square of the shapes, so the shape
 * limit alone does not bound the time: a few dozen hairlines across one word
 * cost thousands of times what a band does. An item over it is not trusted.
 * It runs in the process that has the job, outside the reader's deadline.
 */
export const MAX_BACKGROUND_WORK = 30_000;

/** The most steps all the items of one page may cost together. */
export const MAX_PAGE_BACKGROUND_WORK = 2_000_000;

function channel(hex: string, at: number): number {
  const value = parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

const isHex = (colour: string): boolean => /^#[0-9a-f]{6}$/i.test(colour);

function luminance(hex: string): number {
  return (
    0.2126 * channel(hex, 1) +
    0.7152 * channel(hex, 3) +
    0.0722 * channel(hex, 5)
  );
}

/** The WCAG contrast ratio of two #rrggbb colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

function overlaps(a: UserBox, b: UserBox): boolean {
  return (
    Math.min(a[2], b[2]) > Math.max(a[0], b[0]) &&
    Math.min(a[3], b[3]) > Math.max(a[1], b[1])
  );
}

const contains = (box: UserBox, x: number, y: number): boolean =>
  x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

function sortedUnique(values: number[]): number[] {
  return [...new Set(values)].sort((p, q) => p - q);
}

/** A piece of the item's box that a plain background covers. */
interface BackingPiece {
  readonly area: number;
  readonly fill: string;
}

/** What lies plainly behind one item, found once and asked of each colour in it. */
export interface Background {
  /** The item's box, in square points. */
  readonly area: number;
  readonly pieces: readonly BackingPiece[];
}

/**
 * Cuts the item's box at every edge of every shape that overlaps it, and finds
 * what plainly backs each piece: the topmost shape at the middle of a piece
 * decides it, so a dark band that a later white shape covers half of backs
 * half. A shape only backs when it was painted before the item's first glyph;
 * one painted between its glyphs can only take cover away, and one painted
 * after it is not looked at: text covered later is a different trick.
 *
 * Null when nothing can be proved: no shape under the item, too many of them,
 * or too much work to sweep them (see MAX_BACKGROUND_WORK). That is the strict
 * answer, since the text is then judged as bare.
 */
export function backgroundOf(backdrop: Backdrop): Background | null {
  const { box, firstSeq, lastSeq } = backdrop;
  const area = (box[2] - box[0]) * (box[3] - box[1]);
  if (!(area > 0)) return null;

  const under = backdrop.shapes
    .filter((shape) => shape.seq < lastSeq && overlaps(shape.box, box))
    .map((shape) =>
      shape.seq < firstSeq ? shape : { ...shape, backing: false },
    )
    .sort((p, q) => p.seq - q.seq);
  if (under.length === 0 || under.length > MAX_SHAPES_PER_ITEM) return null;

  const clip = (value: number, low: number, high: number): number =>
    Math.min(Math.max(value, low), high);
  const xs = sortedUnique([
    box[0],
    box[2],
    ...under.flatMap((s) => [
      clip(s.box[0], box[0], box[2]),
      clip(s.box[2], box[0], box[2]),
    ]),
  ]);
  const ys = sortedUnique([
    box[1],
    box[3],
    ...under.flatMap((s) => [
      clip(s.box[1], box[1], box[3]),
      clip(s.box[3], box[1], box[3]),
    ]),
  ]);

  const cost = (xs.length - 1) * (ys.length - 1) * under.length;
  if (cost > MAX_BACKGROUND_WORK) return null;
  if (backdrop.work !== undefined) {
    if (cost > backdrop.work.left) return null;
    backdrop.work.left -= cost;
  }

  const pieces: BackingPiece[] = [];
  for (let i = 0; i + 1 < xs.length; i += 1) {
    for (let j = 0; j + 1 < ys.length; j += 1) {
      const x0 = xs[i] ?? 0;
      const x1 = xs[i + 1] ?? 0;
      const y0 = ys[j] ?? 0;
      const y1 = ys[j + 1] ?? 0;
      const top = under.findLast((s) =>
        contains(s.box, (x0 + x1) / 2, (y0 + y1) / 2),
      );
      if (top?.backing === true && top.fill !== null && isHex(top.fill)) {
        pieces.push({ area: (x1 - x0) * (y1 - y0), fill: top.fill });
      }
    }
  }
  return { area, pieces };
}

/**
 * True when light text of colour `textFill` has a plain background of at least
 * 3:1 contrast behind at least 90% of its box.
 */
export function isBackedBy(
  textFill: string,
  background: Background | null,
): boolean {
  if (background === null || !isHex(textFill)) return false;
  let backed = 0;
  for (const piece of background.pieces) {
    if (contrastRatio(textFill, piece.fill) >= MIN_BACKGROUND_CONTRAST) {
      backed += piece.area;
    }
  }
  return backed / background.area >= MIN_BACKGROUND_COVER - 1e-9;
}

/** `backgroundOf` and `isBackedBy` for one colour. For several colours of one item, find the background once. */
export function hasBackground(textFill: string, backdrop: Backdrop): boolean {
  return isBackedBy(textFill, backgroundOf(backdrop));
}
