import type { DocumentLegibility } from "@orderpilot/shared";
import type { IndexedPage, Segment } from "../text-layer.js";
import { plainText } from "./prompt-text.js";
import { PAGE_LIMITS, type PageAnswer } from "./read-page-prompt.js";

// Turns what a vision model said about one picture into the segments of a page
// (ADR 0085). Pure: it validates, strips, drops, clusters and numbers, and it
// reads nothing but its input. What the model returned is a claim, so every
// segment it makes is flagged `model_read` with the legibility the model gave,
// and a line it could not place is left out and counted, never kept without a
// place.

/** A box may be this many pixels outside the picture before the line is dropped. */
export const EDGE_TOLERANCE_PX = 2;
/** A line smaller than this many square pixels is not text anyone can read. */
export const MIN_BOX_AREA_PX = 12;
/** The least width a character can have in a picture sent at this size. */
export const MIN_CHARACTER_WIDTH_PX = 1.5;
/** An identical line may appear this many times: a repeat past it is a model looping. */
export const MAX_REPEATS = 3;
/** More than this share of the lines dropped for their box, and the whole answer is not trusted. */
export const MAX_DROPPED_SHARE = 0.3;
const BOX_DECIMALS = 5;

/** Where the picture lies on the page, as fractions of the page. A photo fills it. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
export const WHOLE_PAGE: Placement = { x: 0, y: 0, w: 1, h: 1 };

export interface PageToAssemble {
  readonly answer: PageAnswer;
  /** The size of the picture we sent, which the model's boxes are in. */
  readonly sent: { readonly width: number; readonly height: number };
  readonly placement?: Placement;
  readonly pageNo: number;
  /** The number of the first segment of this page: ids run on across pages. */
  readonly firstSegmentNo: number;
}

export type AssembledPage =
  | {
      readonly ok: true;
      readonly kind: PageAnswer["kind"];
      readonly page: IndexedPage;
      readonly counts: Readonly<Record<DocumentLegibility, number>>;
      /** Lines the model returned that were not kept: no place, a repeat, or nothing left after stripping. */
      readonly leftOut: number;
      readonly nextSegmentNo: number;
    }
  | { readonly ok: false; readonly reason: AnswerProblem };

export type AnswerProblem =
  "too_many_lines" | "line_too_long" | "no_lines" | "too_many_dropped";

interface Placed {
  readonly text: string;
  readonly legibility: DocumentLegibility;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const round = (n: number): number => {
  const scale = 10 ** BOX_DECIMALS;
  return Math.round(n * scale) / scale;
};

const clamp = (n: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, n));

export class PageReadAssembler {
  assemble(input: PageToAssemble): AssembledPage {
    const { answer, sent } = input;
    const placement = input.placement ?? WHOLE_PAGE;
    if (answer.lines.length > PAGE_LIMITS.maxLines) {
      return { ok: false, reason: "too_many_lines" };
    }
    if (answer.kind === "document" && answer.lines.length === 0) {
      return { ok: false, reason: "no_lines" };
    }

    const kept: Placed[] = [];
    let unplaced = 0;
    for (const line of answer.lines) {
      const text = plainText(line.text);
      if (Array.from(text).length > PAGE_LIMITS.maxLineCharacters) {
        return { ok: false, reason: "line_too_long" };
      }
      const placed = this.place(text, line.legibility, line.box, sent);
      if (placed === null) unplaced += 1;
      else kept.push(placed);
    }
    if (
      answer.lines.length > 0 &&
      unplaced / answer.lines.length > MAX_DROPPED_SHARE
    ) {
      return { ok: false, reason: "too_many_dropped" };
    }

    const { lines, repeats } = this.withoutRepeats(kept);
    const ordered = this.inReadingOrder(lines);
    const counts: Record<DocumentLegibility, number> = {
      clear: 0,
      faint: 0,
      unsure: 0,
    };
    let number = input.firstSegmentNo;
    const segments: Segment[] = ordered.flatMap((row, rowIndex) =>
      row.map((line): Segment => {
        counts[line.legibility] += 1;
        const id = `s${String(number)}`;
        number += 1;
        return {
          id,
          row: rowIndex,
          text: line.text,
          box: [
            round(placement.x + (line.x0 / sent.width) * placement.w),
            round(placement.y + (line.y0 / sent.height) * placement.h),
            round(((line.x1 - line.x0) / sent.width) * placement.w),
            round(((line.y1 - line.y0) / sent.height) * placement.h),
          ],
          fontSize: round(((line.y1 - line.y0) / sent.height) * placement.h),
          flags: [{ flag: "model_read", legibility: line.legibility }],
        };
      }),
    );
    return {
      ok: true,
      kind: answer.kind,
      page: {
        pageNo: input.pageNo,
        widthPt: sent.width,
        heightPt: sent.height,
        rotation: 0,
        characters: segments.reduce((sum, s) => sum + s.text.length, 0),
        segments,
      },
      counts,
      leftOut: unplaced + repeats,
      nextSegmentNo: number,
    };
  }

  /** The line with its box clamped into the picture, or null when it has no honest place. */
  private place(
    text: string,
    legibility: DocumentLegibility,
    box: readonly number[],
    sent: { readonly width: number; readonly height: number },
  ): Placed | null {
    const [x0, y0, x1, y1] = box;
    if (
      box.length !== 4 ||
      x0 === undefined ||
      y0 === undefined ||
      x1 === undefined ||
      y1 === undefined ||
      text === ""
    ) {
      return null;
    }
    const tolerance = EDGE_TOLERANCE_PX;
    if (
      x0 < -tolerance ||
      y0 < -tolerance ||
      x1 > sent.width + tolerance ||
      y1 > sent.height + tolerance
    ) {
      return null;
    }
    const left = clamp(x0, 0, sent.width);
    const top = clamp(y0, 0, sent.height);
    const right = clamp(x1, 0, sent.width);
    const bottom = clamp(y1, 0, sent.height);
    const width = right - left;
    const height = bottom - top;
    if (width <= 0 || height <= 0 || width * height < MIN_BOX_AREA_PX) {
      return null;
    }
    // More characters than the box can hold: the box is not this line's.
    if (Array.from(text).length * MIN_CHARACTER_WIDTH_PX > width) return null;
    return { text, legibility, x0: left, y0: top, x1: right, y1: bottom };
  }

  private withoutRepeats(lines: readonly Placed[]): {
    lines: Placed[];
    repeats: number;
  } {
    const seen = new Map<string, number>();
    const kept: Placed[] = [];
    let repeats = 0;
    for (const line of lines) {
      const times = (seen.get(line.text) ?? 0) + 1;
      seen.set(line.text, times);
      if (times > MAX_REPEATS) repeats += 1;
      else kept.push(line);
    }
    return { lines: kept, repeats };
  }

  /**
   * Rows by the vertical centre of the boxes, not by the model's order: a line
   * joins the row of the first line whose centre is within half the shorter
   * height of its own. Each row runs left to right, and rows top to bottom.
   */
  private inReadingOrder(lines: readonly Placed[]): Placed[][] {
    const byCentre = [...lines].sort(
      (a, b) => a.y0 + a.y1 - (b.y0 + b.y1) || a.x0 - b.x0,
    );
    const rows: { centre: number; height: number; lines: Placed[] }[] = [];
    for (const line of byCentre) {
      const centre = (line.y0 + line.y1) / 2;
      const height = line.y1 - line.y0;
      const row = rows.at(-1);
      if (
        row !== undefined &&
        Math.abs(centre - row.centre) <= 0.5 * Math.min(height, row.height)
      ) {
        row.lines.push(line);
      } else {
        rows.push({ centre, height, lines: [line] });
      }
    }
    return rows.map((row) => [...row.lines].sort((a, b) => a.x0 - b.x0));
  }
}
