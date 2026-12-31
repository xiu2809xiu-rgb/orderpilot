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
}
interface Pdf {
  readonly numPages: number;
  getPage(number: number): Promise<{
    getTextContent(): Promise<{ items: readonly TextItem[] }>;
  }>;
}

/**
 * The words of a PDF as they stand on each page: one entry for each line from
 * the top, with a bar between two texts that stand beside each other.
 */
export async function linesOn(
  pdf: Uint8Array,
): Promise<readonly (readonly string[])[]> {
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
    const document = await task.promise;
    const pages: string[][] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      const lines = new Map<number, { x: number; words: string }[]>();
      for (const { str = "", transform = [] } of items) {
        if (str.trim() === "") continue;
        const y = Math.round((transform[5] ?? 0) * 10);
        const line = lines.get(y) ?? [];
        line.push({ x: transform[4] ?? 0, words: str });
        lines.set(y, line);
      }
      pages.push(
        [...lines]
          .sort(([a], [b]) => b - a)
          .map(([, line]) =>
            line
              .sort((a, b) => a.x - b.x)
              .map(({ words }) => words)
              .join(" | "),
          ),
      );
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
