// The inverse of the renderer, for the Mock AI of the next step: it reads the
// document block of a call back into pages, rows and pieces. It is also what
// proves the escape: a round trip returns what the renderer was given, so no
// text of a document ever became a tag.

export interface PromptSegment {
  readonly id: string;
  /** Percent of the page width, 0 to 100. */
  readonly x: number;
  readonly hidden: boolean;
  readonly modelRead: boolean;
  /** As shown: the escaped text of the piece. */
  readonly text: string;
}

export interface PromptRow {
  /** Counted from 0 as `Segment.row` is: the printed "r1" is row 0. */
  readonly row: number;
  readonly segments: readonly PromptSegment[];
}

export interface PromptPage {
  readonly pageNo: number;
  readonly pageCount: number;
  readonly rows: readonly PromptRow[];
}

const OPENING_LINE =
  /^<untrusted-data id="([A-Za-z0-9]{8,64})" label="([a-z][a-z0-9._:-]{0,59})">$/gm;
const PAGE_LINE = /^=== page (\d+) of (\d+) ===$/;
const ROW_START = /^r(\d+) /;
const TAG = /\[s([1-9]\d{0,6})@(\d{1,3})( hidden)?( model-read)?\] /g;
/** Between two pieces of a row. */
const SEPARATOR = "   ";

/** Reads the call's text back. It never builds a pattern from text it was given. */
export class PoPromptParser {
  /**
   * The text of the one block with this label in a user message, or null when
   * there is none, or two, or no closing line. The nonce comes from the
   * opening line itself, and the closing line is looked for with indexOf.
   */
  blockOf(userText: string, label: string): string | null {
    const openings = [...userText.matchAll(OPENING_LINE)].filter(
      (found) => found[2] === label,
    );
    const only = openings[0];
    if (openings.length !== 1 || only?.index === undefined) return null;
    const afterOpening = only.index + only[0].length;
    const closing = `\n</untrusted-data id="${only[1] ?? ""}">`;
    const closeAt = userText.indexOf(closing, afterOpening);
    if (closeAt < 0) return null;
    return userText.slice(afterOpening + 1, closeAt);
  }

  parse(body: string): PromptPage[] {
    const pages: { pageNo: number; pageCount: number; rows: PromptRow[] }[] =
      [];
    for (const line of body.split("\n")) {
      if (line === "") continue;
      const page = PAGE_LINE.exec(line);
      if (page?.[1] !== undefined && page[2] !== undefined) {
        pages.push({
          pageNo: Number(page[1]),
          pageCount: Number(page[2]),
          rows: [],
        });
        continue;
      }
      const start = ROW_START.exec(line);
      const current = pages[pages.length - 1];
      if (start?.[1] === undefined || current === undefined) {
        throw new RangeError(`A line the renderer never writes: ${line}`);
      }
      const row = Number(start[1]) - 1;
      if (row < 0) throw new RangeError("A row is numbered from r1.");
      current.rows.push({
        row,
        segments: this.segmentsOf(line.slice(start[0].length)),
      });
    }
    return pages;
  }

  private segmentsOf(rest: string): PromptSegment[] {
    const tags = [...rest.matchAll(TAG)];
    if (tags[0]?.index !== 0) {
      throw new RangeError("A row must start with the tag of a piece.");
    }
    return tags.map((tag, at) => {
      const textStart = tag.index + tag[0].length;
      const next = tags[at + 1];
      let text: string;
      if (next?.index === undefined) {
        text = rest.slice(textStart);
      } else {
        const before = rest.slice(textStart, next.index);
        if (!before.endsWith(SEPARATOR)) {
          throw new RangeError("Two pieces of a row are three spaces apart.");
        }
        text = before.slice(0, before.length - SEPARATOR.length);
      }
      const x = Number(tag[2]);
      if (x > 100) throw new RangeError("X is a percent, 0 to 100.");
      return {
        id: `s${tag[1] ?? ""}`,
        x,
        hidden: tag[3] !== undefined,
        modelRead: tag[4] !== undefined,
        text,
      };
    });
  }
}
