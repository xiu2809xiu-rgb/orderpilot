import {
  packedBytesOf,
  readZipDirectory,
} from "../../documents/reader/zip-directory.mjs";

/** The files of an archive as a program that opens it lists them, by their path. */
export function filesIn(archive: Uint8Array): ReadonlyMap<string, Uint8Array> {
  const directory = readZipDirectory(archive, 0xffff);
  if (!directory.ok) throw new Error(`Not an archive: ${directory.reason}`);
  return new Map(
    directory.entries.map((entry) => {
      const bytes = packedBytesOf(archive, entry, directory.directoryOffset);
      if (bytes === null || entry.method !== 0 || bytes.length !== entry.size) {
        throw new Error(`${entry.name} is not whole`);
      }
      return [entry.name, bytes];
    }),
  );
}

interface TextItem {
  readonly str?: string;
  readonly transform?: readonly number[];
  readonly width?: number;
}
interface Pdf {
  readonly numPages: number;
  getPage(number: number): Promise<{
    getTextContent(): Promise<{ items: readonly TextItem[] }>;
  }>;
  getMetadata(): Promise<{ info: Readonly<Record<string, unknown>> }>;
}

/** Words that stand together on a page: from its left edge, and up from its lower one. */
export interface PlacedWords {
  readonly words: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly size: number;
}

async function whileOpen<T>(
  pdf: Uint8Array,
  read: (document: Pdf) => Promise<T>,
): Promise<T> {
  const { getDocument } = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as {
    getDocument: (options: Record<string, unknown>) => {
      readonly promise: Promise<Pdf>;
      destroy(): Promise<void>;
    };
  };
  const task = getDocument({
    // pdf.js takes the bytes for itself.
    data: new Uint8Array(pdf),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    return await read(await task.promise);
  } finally {
    await task.destroy();
  }
}

/** Every text of a PDF, page by page, with the place it has there. */
export function wordsOn(
  pdf: Uint8Array,
): Promise<readonly (readonly PlacedWords[])[]> {
  return whileOpen(pdf, async (document) => {
    const pages: PlacedWords[][] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      pages.push(
        items.flatMap(({ str = "", transform = [], width = 0 }) => {
          const [size = 0, , , , x = 0, y = 0] = transform;
          return str.trim() === "" ? [] : [{ words: str, x, y, width, size }];
        }),
      );
    }
    return pages;
  });
}

/**
 * The words of a PDF as they stand on each page: one entry for each line from
 * the top, with a bar between two texts that stand beside each other.
 */
export async function linesOn(
  pdf: Uint8Array,
): Promise<readonly (readonly string[])[]> {
  return (await wordsOn(pdf)).map((placed) =>
    [...Map.groupBy(placed, ({ y }) => Math.round(y * 10))]
      .sort(([a], [b]) => b - a)
      .map(([, line]) =>
        line
          .sort((a, b) => a.x - b.x)
          .map(({ words }) => words)
          .join(" | "),
      ),
  );
}

/** What a PDF says of itself to a program that lists it: its title, who made it, and so on. */
export function describedAs(
  pdf: Uint8Array,
): Promise<Readonly<Record<string, unknown>>> {
  return whileOpen(
    pdf,
    async (document) => (await document.getMetadata()).info,
  );
}
