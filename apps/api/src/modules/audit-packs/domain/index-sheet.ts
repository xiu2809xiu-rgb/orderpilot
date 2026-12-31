import {
  Canvas,
  PAGE,
  drawable,
  textWidth,
  type Color,
  type TextStyle,
} from "@orderpilot/synthetic-documents";

const LEFT = 44;
const RIGHT = PAGE.width - 44;
const TOP = 52;
/** Where the text of a page ends. Its foot stands below. */
const BOTTOM = PAGE.height - 56;

const INK: Color = [0.07, 0.13, 0.2];
const GREY: Color = [0.38, 0.44, 0.5];
const RULE: Color = [0.86, 0.88, 0.9];

/** The few looks that the index has. */
export const LOOKS = {
  title: { font: "sansBold", size: 20, color: INK },
  heading: { font: "sansBold", size: 12, color: INK },
  strong: { font: "sansBold", size: 9, color: INK },
  body: { font: "sans", size: 9, color: INK },
  quiet: { font: "sans", size: 9, color: GREY },
  label: { font: "sans", size: 7.5, color: GREY },
} as const satisfies Record<string, TextStyle>;
export type Look = keyof typeof LOOKS;

/** A column of a table: where it begins, as points from the left edge, and how wide it is. */
export interface Column {
  readonly label: string;
  readonly at: number;
  readonly width: number;
}

/** What stands in one column of a row. Each text of a list begins a line of its own. */
export type Cell = string | readonly string[];

const leading = (look: Look) => LOOKS[look].size * 1.35;

/**
 * Lines of text on A4, one under the other, on as many pages as they need. It
 * knows nothing of what an index says: only how a heading, a paragraph and a
 * table row are set, and where a page ends.
 */
export class IndexSheet {
  private readonly canvas = new Canvas();
  private y = TOP;
  /** Said again at the top when a page ends within something. */
  private running: string | null = null;

  /** Text over the whole width. */
  text(words: string, look: Look, gapAfter = 0): void {
    for (const line of this.fit(words, RIGHT - LEFT, look)) {
      this.room(leading(look));
      this.y += leading(look);
      this.canvas.text(line, LEFT, this.y, LOOKS[look]);
    }
    this.y += gapAfter;
  }

  /** Two texts on one line: the second stands at the right edge. */
  pair(left: string, right: string, look: Look, rightLook: Look): void {
    const at = this.fit(right, 200, rightLook)[0] ?? "";
    const { font, size } = LOOKS[rightLook];
    const free = RIGHT - LEFT - textWidth(font, at, size) - 12;
    const lines = this.fit(left, free, look);
    lines.forEach((line, index) => {
      this.room(leading(look));
      this.y += leading(look);
      this.canvas.text(line, LEFT, this.y, LOOKS[look]);
      if (index === 0) {
        this.canvas.text(at, RIGHT, this.y, {
          ...LOOKS[rightLook],
          align: "right",
        });
      }
    });
  }

  /** The names of the columns, with a line under them. */
  head(columns: readonly Column[]): void {
    this.room(leading("label") + leading("body") + 12);
    this.y += leading("label");
    for (const { label, at } of columns) {
      this.canvas.text(label, LEFT + at, this.y, LOOKS.label);
    }
    this.y += 4;
    this.rule();
  }

  /** One row. A text that is too long for its column goes on below, and the row stays on one page. */
  row(
    columns: readonly Column[],
    cells: readonly Cell[],
    look: Look = "body",
  ): void {
    const lines = columns.map(({ width }, index) =>
      [cells[index] ?? ""]
        .flat()
        .flatMap((words) => this.fit(words, width, look)),
    );
    const deepest = Math.max(...lines.map((cell) => cell.length));
    if (this.room(deepest * leading(look) + 4)) this.head(columns);
    columns.forEach(({ at }, index) => {
      (lines[index] ?? []).forEach((line, below) => {
        this.canvas.text(
          line,
          LEFT + at,
          this.y + (below + 1) * leading(look),
          LOOKS[look],
        );
      });
    });
    this.y += deepest * leading(look) + 4;
  }

  /** A block that is named again when it runs on to the next page. */
  begin(name: string, needs: number): void {
    this.running = null;
    this.room(needs);
    this.running = name;
  }

  /** What comes next belongs to no block. */
  close(): void {
    this.running = null;
  }

  gap(points: number): void {
    this.y += points;
  }

  rule(): void {
    this.canvas.line([LEFT, this.y], [RIGHT, this.y], RULE, 0.5);
  }

  /**
   * Every page with what stands at its foot: what this is, and which page of
   * how many. The foot is one line, so a very long one loses its last words.
   */
  finish(foot: string): Canvas["pages"] {
    const { pages } = this.canvas;
    const y = PAGE.height - 28;
    const { font, size, color } = LOOKS.label;
    pages.forEach((ops, index) => {
      const number = `Page ${String(index + 1)} of ${String(pages.length)}`;
      const x = RIGHT - textWidth(font, number, size);
      const at = { kind: "text", font, size, color, y } as const;
      const [text = ""] = this.fit(foot, x - 12 - LEFT, "label");
      ops.push({ ...at, x: LEFT, text });
      ops.push({ ...at, x, text: number });
    });
    return pages;
  }

  /** Starts a new page when these points do not fit on this one, and says so. */
  private room(points: number): boolean {
    if (this.y + points <= BOTTOM) return false;
    this.canvas.newPage();
    this.y = TOP;
    if (this.running !== null) {
      this.y += leading("quiet");
      this.canvas.text(
        drawable(LOOKS.quiet.font, `${this.running}, continued`),
        LEFT,
        this.y,
        LOOKS.quiet,
      );
      this.y += 6;
    }
    return true;
  }

  private fit(words: string, width: number, look: Look): readonly string[] {
    const { font, size } = LOOKS[look];
    return linesOf(drawable(font, words), width, (text) =>
      textWidth(font, text, size),
    );
  }
}

/**
 * The lines of a text that has this width. A word that is wider than that, such
 * as a long reference, is broken where it reaches the edge: it would else run
 * into the next column. Words are measured one by one, because an index says
 * the same ones again and again and the font keeps what it has measured.
 */
export function linesOf(
  text: string,
  width: number,
  wide: (text: string) => number,
): readonly string[] {
  const blank = wide(" ");
  const lines: string[] = [];
  let line = "";
  let used = 0;
  for (const word of text.split(" ").filter((part) => part !== "")) {
    for (const piece of brokenAt(word, width, wide)) {
      const step = wide(piece);
      if (line !== "" && used + blank + step > width) {
        lines.push(line);
        line = "";
        used = 0;
      }
      used += line === "" ? step : blank + step;
      line = line === "" ? piece : `${line} ${piece}`;
    }
  }
  return line === "" ? lines : [...lines, line];
}

function brokenAt(
  word: string,
  width: number,
  wide: (text: string) => number,
): readonly string[] {
  if (wide(word) <= width) return [word];
  const pieces: string[] = [];
  let piece = "";
  let used = 0;
  for (const character of word) {
    const step = wide(character);
    if (piece !== "" && used + step > width) {
      pieces.push(piece);
      piece = "";
      used = 0;
    }
    piece += character;
    used += step;
  }
  return [...pieces, piece];
}
