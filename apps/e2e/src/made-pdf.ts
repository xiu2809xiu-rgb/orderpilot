// A PDF written from its bytes, for what no paper of the demo folder has, such
// as more than two pages.

/** Words, and how far from the left edge they start, in points. `unseen` prints them in the paper's own white. */
export interface PdfWords {
  readonly x: number;
  readonly words: string;
  readonly unseen?: boolean;
}

/** One line of a page: words at the left margin, or the words of each column. Empty words leave the place empty. */
export type PdfLine = string | readonly PdfWords[];

/** How large a page is, in points. */
export interface PdfSize {
  readonly width: number;
  readonly height: number;
}

export const A4: PdfSize = { width: 595, height: 842 };
const LEFT = 56;
/** How far the first line stands under the top edge. */
const ABOVE = 62;
const LINE = 20;

/** Words between the brackets that a PDF writes them in. */
const inBrackets = (words: string) =>
  `(${words.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)")})`;

const wordsOf = (line: PdfLine): readonly PdfWords[] =>
  (typeof line === "string" ? [{ x: LEFT, words: line }] : line).filter(
    ({ words }) => words !== "",
  );

const contentOf = (lines: readonly PdfLine[], { height }: PdfSize): string =>
  lines
    .flatMap((line, at) =>
      wordsOf(line).map(
        ({ x, words, unseen = false }) =>
          `BT /F1 11 Tf ${unseen ? "1" : "0"} g ${String(x)} ${String(height - ABOVE - at * LINE)} Td ${inBrackets(words)} Tj ET`,
      ),
    )
    .join("\n");

/**
 * A page for each list of lines, in Helvetica. The words are plain ASCII. The
 * sizes go to the pages in their order, and a page without one is an A4 sheet.
 */
export function madePdf(
  pages: readonly (readonly PdfLine[])[],
  sizes: readonly PdfSize[] = [],
): Buffer {
  // The catalog, the list of pages and the font come first; then two objects for each page.
  const pageAt = (at: number) => 4 + at * 2;
  const kids = pages.map((_, at) => `${String(pageAt(at))} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${String(pages.length)} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((lines, at) => {
      const size = sizes[at] ?? A4;
      const content = contentOf(lines, size);
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${String(size.width)} ${String(size.height)}] ` +
          `/Resources << /Font << /F1 3 0 R >> >> /Contents ${String(pageAt(at) + 1)} 0 R >>`,
        `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ];
  let file = "%PDF-1.4\n";
  const places = objects.map((body, at) => {
    const place = file.length;
    file += `${String(at + 1)} 0 obj\n${body}\nendobj\n`;
    return `${String(place).padStart(10, "0")} 00000 n \n`;
  });
  const end = file.length;
  const count = String(objects.length + 1);
  file +=
    `xref\n0 ${count}\n0000000000 65535 f \n${places.join("")}` +
    `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${String(end)}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}
