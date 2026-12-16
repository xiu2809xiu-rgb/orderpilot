import { readFileSync } from "node:fs";
import {
  clip,
  concatTransformationMatrix,
  degrees,
  drawObject,
  endPath,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingRgbColor,
  StandardFonts,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import { jpegOf, pngOf } from "./scan-images.js";

// Synthetic scanned PDFs for the tests of story 2 of the vision reader
// (ADR 0085), made in code. A page is one or more images and, where a test
// wants it, a little text. The picture used throughout is the same: red on the
// left half, green top right, blue bottom right, and a black square near the
// top left corner, so that a test can say where each ended up by colour.

export const A4: readonly [number, number] = [595, 842];
/** The matrix that puts an image over the whole of an A4 page. */
export const FULL_PAGE = [595, 0, 0, 842, 0, 0] as const;

export type Rgb = readonly [number, number, number];
export const RED: Rgb = [220, 30, 30];
export const GREEN: Rgb = [30, 200, 30];
export const BLUE: Rgb = [30, 30, 220];
export const WHITE: Rgb = [255, 255, 255];
export const BLACK: Rgb = [0, 0, 0];

/** The colour of the picture at (u, v), both from 0 to 1, v counted from the top of the image. */
export function patternColor(u: number, v: number): Rgb {
  if (u < 0.5) return RED;
  return v < 0.5 ? GREEN : BLUE;
}

/** The pattern as RGBA pixels of a width and a height. */
export function patternPixels(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const square = x >= 10 && x < 30 && y >= 10 && y < 30;
      const [r, g, b] = square
        ? BLACK
        : patternColor((x + 0.5) / width, (y + 0.5) / height);
      const at = (y * width + x) * 4;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
      data[at + 3] = 255;
    }
  }
  return data;
}

/** The 4:2:0 JPEG that Chromium made of the same pattern (200 x 283), kept as a fixture. */
export const CHROMIUM_JPEG_420 = new Uint8Array(
  readFileSync(new URL("../fixtures/scan-420.jpg", import.meta.url)),
);

// A copy: a small Buffer lives in Node's shared pool, and pdf-lib reads the
// whole pool's ArrayBuffer instead of the bytes of the file.
export const jpegPattern = (width: number, height: number): Uint8Array =>
  new Uint8Array(jpegOf(patternPixels(width, height), width, height, 92));
export const pngPattern = (width: number, height: number): Uint8Array =>
  new Uint8Array(pngOf(patternPixels(width, height), width, height));

type Matrix = readonly [number, number, number, number, number, number];

export interface Placement {
  readonly matrix: Matrix;
  /** A rectangle in page points that the image is clipped to. */
  readonly clipTo?: readonly [number, number, number, number];
  /** A plain fill colour set before the image, for a mask: 0 to 1 a channel. */
  readonly fill?: Rgb;
}

let names = 0;

/** Draws an image object on a page under a matrix, optionally clipped and under a fill colour. */
export function place(page: PDFPage, ref: PDFRef, at: Placement): void {
  names += 1;
  const name = page.node.newXObject(`Im${String(names)}`, ref);
  page.pushOperators(pushGraphicsState());
  if (at.clipTo) {
    const [x, y, w, h] = at.clipTo;
    page.pushOperators(rectangle(x, y, w, h), clip(), endPath());
  }
  if (at.fill) {
    const [r, g, b] = at.fill;
    page.pushOperators(setFillingRgbColor(r / 255, g / 255, b / 255));
  }
  page.pushOperators(
    concatTransformationMatrix(...at.matrix),
    drawObject(name),
    popGraphicsState(),
  );
}

/** An image stream written raw (Flate), for the kinds pdf-lib has no helper for. */
export function rawImage(
  doc: PDFDocument,
  entries: Record<string, unknown>,
  data: Uint8Array,
): PDFRef {
  return doc.context.register(
    doc.context.flateStream(data, {
      Type: "XObject",
      Subtype: "Image",
      ...entries,
    }),
  );
}

/** A one-page PDF: `draw` puts what is wanted on the page. */
export async function scanPage(
  draw: (doc: PDFDocument, page: PDFPage) => Promise<void> | void,
  options: { rotate?: 0 | 90 | 180 | 270 } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([...A4]);
  if (options.rotate) page.setRotation(degrees(options.rotate));
  await draw(doc, page);
  return doc.save({ useObjectStreams: false });
}

/** A PDF whose pages each hold: a scan, some text, both, or nothing. */
export interface PageSpec {
  readonly scan?: boolean;
  readonly text?: string;
}

export async function pdfOfPages(
  pages: readonly PageSpec[],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const spec of pages) {
    const page = doc.addPage([...A4]);
    if (spec.scan) {
      const ref = (await doc.embedJpg(jpegPattern(300, 424))).ref;
      place(page, ref, { matrix: FULL_PAGE });
    }
    if (spec.text) {
      page.drawText(spec.text, { x: 50, y: 700, size: 14, font });
    }
  }
  return doc.save({ useObjectStreams: false });
}

/** The same scan page, with a script that runs when the file is opened. */
export async function scanWithScript(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([...A4]);
  const ref = (await doc.embedJpg(jpegPattern(300, 424))).ref;
  place(page, ref, { matrix: FULL_PAGE });
  const action = doc.context.obj({
    S: "JavaScript",
    JS: PDFString.of("app.alert('x')"),
  });
  doc.catalog.set(PDFName.of("OpenAction"), action);
  return doc.save({ useObjectStreams: false });
}

/**
 * A page that is one JBIG2 image, 64 x 80, all black: an MMR-coded generic
 * region. pdf.js decodes JBIG2 with a WebAssembly module, so this is the page
 * that shows whether the wasm folder was found.
 */
export async function jbig2BlackPage(): Promise<Uint8Array> {
  const width = 64;
  const height = 80;
  const bits: number[] = [];
  const push = (text: string): void => {
    for (const c of text) bits.push(Number(c));
  };
  // Row 0 in horizontal mode: white run 0, then a black run of 64.
  push("001" + "00110101" + "0000001111" + "0000110111");
  // Every other row repeats the one above it: vertical mode, twice.
  for (let row = 1; row < height; row += 1) push("11");
  push("000000000001000000000001"); // end of facsimile block
  while (bits.length % 8 !== 0) bits.push(0);
  const mmr = Buffer.alloc(bits.length / 8);
  bits.forEach((bit, at) => {
    if (bit) mmr[at >> 3] = (mmr[at >> 3] ?? 0) | (0x80 >> (at & 7));
  });
  const u32 = (n: number): Buffer => {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(n);
    return out;
  };
  const segment = (no: number, type: number, data: Buffer): Buffer =>
    Buffer.concat([u32(no), Buffer.from([type, 0, 1]), u32(data.length), data]);
  const pageInfo = Buffer.concat([
    u32(width),
    u32(height),
    u32(0),
    u32(0),
    Buffer.from([0, 0, 0]),
  ]);
  const region = Buffer.concat([
    u32(width),
    u32(height),
    u32(0),
    u32(0),
    Buffer.from([0, 1]),
    mmr,
  ]);
  const stream = Buffer.concat([
    segment(0, 48, pageInfo),
    segment(1, 38, region),
  ]);
  const doc = await PDFDocument.create();
  const page = doc.addPage([...A4]);
  const ref = doc.context.register(
    PDFRawStream.of(
      doc.context.obj({
        Type: "XObject",
        Subtype: "Image",
        Width: width,
        Height: height,
        ColorSpace: "DeviceGray",
        BitsPerComponent: 1,
        Filter: "JBIG2Decode",
        Length: stream.length,
      }),
      new Uint8Array(stream),
    ),
  );
  place(page, ref, { matrix: FULL_PAGE });
  return doc.save({ useObjectStreams: false });
}
