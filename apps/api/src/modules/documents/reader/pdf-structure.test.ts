import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface Scan {
  findings: string[];
  unpackedTooLarge: boolean;
  unscanned: boolean;
  imageTooLarge: boolean;
}

async function scan(bytes: Buffer): Promise<Scan> {
  const loaded = (await import(
    pathToFileURL(resolve(import.meta.dirname, "pdf-structure.mjs")).href
  )) as {
    scanStructure: (
      buf: Buffer,
      limits: { maxStreamBytes: number; maxUnpackedBytes: number },
    ) => Scan;
  };
  return loaded.scanStructure(bytes, {
    maxStreamBytes: 8 * 1_048_576,
    maxUnpackedBytes: 32 * 1_048_576,
  });
}

const latin1 = (text: string) => Buffer.from(text, "latin1");

/** The most a hostile file of this size may cost the one reader, in milliseconds. */
const BUDGET_MS = 1_000;

async function timed(bytes: Buffer): Promise<{ result: Scan; ms: number }> {
  await scan(latin1("%PDF-1.4\n")); // load the module before the clock starts
  const started = performance.now();
  const result = await scan(bytes);
  return { result, ms: performance.now() - started };
}

describe("the structure scan: work that grows with the file", () => {
  it("scans a file of repeated /F [ keys with no closing bracket in linear time", async () => {
    const bytes = Buffer.concat([
      latin1("/F [".repeat(32_768)),
      latin1("\n<< /Length 3 >>\nstream\nabc\nendstream\n"),
    ]);
    const { result, ms } = await timed(bytes);
    expect(ms).toBeLessThan(BUDGET_MS);
    expect(result.unpackedTooLarge).toBe(true);
  }, 120_000);

  it("scans a megabyte of lines that hold the word stream and text after it in linear time", async () => {
    const { ms } = await timed(latin1("a stream b\n".repeat(95_000)));
    expect(ms).toBeLessThan(BUDGET_MS);
  }, 120_000);

  it("refuses many small streams whose /Length lands on one long run of comment lines, in linear time", async () => {
    const streams = 2_000;
    const width = 8;
    const piece = (length: number) =>
      `<< /Length ${String(length).padStart(width, "0")} >>\nstream\nx\nendstream\n`;
    const pieceSize = piece(0).length;
    const lengths = Array.from(
      { length: streams },
      (_, i) => (streams - i) * pieceSize - piece(0).indexOf("x"),
    );
    const body = lengths.map(piece).join("");
    const comments = "% a comment line that goes on\n".repeat(9_000);
    const { result, ms } = await timed(latin1(body + comments));
    expect(ms).toBeLessThan(BUDGET_MS);
    expect(result.unpackedTooLarge).toBe(true);
    expect(result.findings).toContain("unmeasured_stream");
  }, 120_000);

  it("looks up a length that many keys refer to, and that many objects define, in linear time", async () => {
    // Every definition of `5 0 obj` is a candidate length, and every
    // `/Length 5 0 R` before the keyword asks for all of them: unless each
    // reference is looked up once, and each look is counted, the work is the
    // product of the two.
    const definitions = Array.from(
      { length: 30_000 },
      (_, i) => `5 0 obj ${String(i + 1)} endobj\n`,
    ).join("");
    const references = "/Length 5 0 R ".repeat(30_000);
    const { result, ms } = await timed(
      latin1(`${definitions}<< ${references}>>\nstream\nabc\nendstream\n`),
    );
    expect(ms).toBeLessThan(BUDGET_MS);
    // No candidate puts `endstream` anywhere but the end, so the stream stands.
    expect(result).toEqual({
      findings: [],
      unpackedTooLarge: false,
      unscanned: false,
      imageTooLarge: false,
    });
  }, 120_000);
});

describe("the structure scan: files written plainly are not refused", () => {
  const packed = deflateSync(latin1("BT (Hello) Tj ET"));
  const size = String(packed.length);
  const file = (dictionary: string) =>
    Buffer.concat([
      latin1(`1 0 obj\n${dictionary}\nstream\n`),
      packed,
      latin1("\nendstream\nendobj\n"),
      latin1(`5 0 obj\n${size}\nendobj\n`),
    ]);

  it.each([
    [
      "a filter array of one name",
      `<< /Filter [/FlateDecode] /Length ${size} >>`,
    ],
    ["a filter that is one name", `<< /Filter /FlateDecode /Length ${size} >>`],
    [
      "a length written as a reference that the file defines",
      "<< /Filter /FlateDecode /Length 5 0 R >>",
    ],
  ])(
    "measures a stream with %s and finds nothing wrong",
    async (_, dictionary) => {
      expect(await scan(file(dictionary))).toEqual({
        findings: [],
        unpackedTooLarge: false,
        unscanned: false,
        imageTooLarge: false,
      });
    },
  );
});

describe("the structure scan: the size of an image (ADR 0085)", () => {
  const big = latin1(
    "<< /Type /XObject /Subtype /Image /Width 9000 /Height 9000 /Length 3 >>\nstream\nabc\nendstream\n",
  );

  it("reads a huge declared size only when the caller sets the cap, as the child that draws does", async () => {
    const loaded = (await import(
      pathToFileURL(resolve(import.meta.dirname, "pdf-structure.mjs")).href
    )) as {
      scanStructure: (buf: Buffer, limits: Record<string, number>) => Scan;
    };
    const base = { maxStreamBytes: 1_048_576, maxUnpackedBytes: 1_048_576 };
    expect(loaded.scanStructure(big, base).imageTooLarge).toBe(false);
    const capped = loaded.scanStructure(big, {
      ...base,
      maxImagePixels: 24_000_000,
    });
    expect(capped.imageTooLarge).toBe(true);
    expect(capped.findings).toContain("oversized_image");
  });
});
