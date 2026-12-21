import type {
  DocumentHiddenReason,
  DocumentLegibility,
} from "@orderpilot/shared";
import type { PaintedShape } from "./background-behind.js";

/**
 * The text of a PDF as the reader hands it over, and as the indexer returns it.
 * Plain data only: it crosses a process boundary and goes into a JSON column.
 */

/** A matrix as pdf.js writes it: [a, b, c, d, e, f]. */
export type Matrix = readonly [number, number, number, number, number, number];

/** One piece of text pdf.js found, with what the reader learned about how it was painted. */
export interface RawTextItem {
  readonly text: string;
  /** Text space to the page's user space (pdf.js `transform`). */
  readonly transform: Matrix;
  /** Advance width, in user space units. */
  readonly width: number;
  /** The font's ascent and descent as fractions of the font size (descent is negative). */
  readonly ascent: number;
  readonly descent: number;
  /** The fill colour as #rrggbb when every glyph of the item shares one, else null. */
  readonly fill: string | null;
  /** Every distinct colour the item's glyphs were painted in: one item can hold black and white text. */
  readonly fills: readonly string[];
  /** Some glyph was painted in an invisible text render mode (3 or 7). */
  readonly invisible: boolean;
  /** The item's glyphs could not all be found among the painted ones, so how it was painted is not known. */
  readonly unmatched: boolean;
  /** The painting order of the item's first and last glyph, or null when they were not found. */
  readonly firstSeq: number | null;
  readonly lastSeq: number | null;
  /**
   * The most that any visible glyph of the item is stretched out of shape (1 or
   * more), and the least it advances along the line, in font sizes,
   * as the page's text state set them. They are read glyph by glyph because
   * pdf.js joins a squeezed piece set close behind plain text into the plain
   * item, whose own scale and average advance then look plain. Left out, the
   * reader gave none.
   */
  readonly glyphStretch?: number;
  readonly glyphStep?: number | null;
}

export interface RawPage {
  readonly pageNo: number;
  /** The page at scale 1, in points, after the page's own /Rotate. */
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
  /** User space to the viewport: top-left origin, y down. */
  readonly viewTransform: Matrix;
  readonly items: readonly RawTextItem[];
  /** What the page paints besides text, in painting order. Empty when the reader could not read it all. */
  readonly shapes: readonly PaintedShape[];
  /**
   * The pictures painted on the page, counting one pdf.js left out. With little
   * text and a picture the page is a scan (ADR 0085). Left out, none.
   */
  readonly images?: number;
}

/** Why a piece of text may be one nobody can see: the list is shared, because the page of a read document carries it. */
export type HiddenReason = DocumentHiddenReason;

/**
 * A mark on a segment. `hidden` is kept, never dropped: a later step caps any
 * value cited from such a segment below the uncertain line.
 */
export type SegmentFlag =
  | { readonly flag: "hidden"; readonly reason: HiddenReason }
  /** Not horizontal on the page: its box is right, but it is not merged into rows. */
  | { readonly flag: "rotated" }
  /**
   * A vision model read this line from a picture. What it holds is a claim
   * about the paper, not the paper: a ceiling caps any value cited from it
   * (ADR 0085).
   */
  | { readonly flag: "model_read"; readonly legibility: DocumentLegibility };

/** [x, y, width, height] as fractions of the page, from its top left corner. */
export type Box = readonly [number, number, number, number];

export interface Segment {
  /** s1, s2, ... across the whole document. */
  readonly id: string;
  /** The row on its page, from the top, counting from 0. */
  readonly row: number;
  readonly text: string;
  readonly box: Box;
  readonly fontSize: number;
  readonly flags: readonly SegmentFlag[];
}

export interface IndexedPage {
  readonly pageNo: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly rotation: number;
  readonly characters: number;
  readonly segments: readonly Segment[];
}
