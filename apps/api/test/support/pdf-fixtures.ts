import { randomUUID } from "node:crypto";
import { crc32, deflateRawSync, deflateSync } from "node:zlib";
import {
  beginText,
  clip,
  concatTransformationMatrix,
  degrees,
  endPath,
  endText,
  fill,
  moveText,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFOperator,
  PDFOperatorNames,
  PDFRawStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingRgbColor,
  setCharacterSpacing,
  setCharacterSqueeze,
  setLineWidth,
  setStrokingRgbColor,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  stroke,
  StandardFonts,
  TextRenderingMode,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";

/**
 * PDFs written in the tests, so that every safety case is a file that was made
 * for it. pdf-lib writes compressed object streams by default, which is how a
 * name is hidden from the first filter of the upload.
 */

interface Made {
  readonly doc: PDFDocument;
  readonly page: PDFPage;
  readonly font: PDFFont;
}

async function start(): Promise<Made> {
  const doc = await PDFDocument.create();
  // A mark no person sees and no reader counts as text: two uploads of these
  // files never share bytes. A file sent again at NEEDS_REVIEW returns its
  // document, so a test that wants a new document must send a new file.
  doc.setSubject(`synthetic-fixture-${randomUUID()}`);
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Purchase order PO-1234", { x: 50, y: 780, size: 14, font });
  page.drawText("Quantity 10 pcs", { x: 50, y: 750, size: 12, font });
  return { doc, page, font };
}

const compressed = { useObjectStreams: true };
const plainObjects = { useObjectStreams: false };

/** Two lines of ordinary text on one page. */
export async function plainPdf(): Promise<Uint8Array> {
  return (await start()).doc.save(compressed);
}

/** A page with text a person cannot see, and the same three kinds in plain sight beside it. */
export async function hiddenTextPdf(): Promise<Uint8Array> {
  const { doc, page, font } = await start();
  page.drawText("Seen black", { x: 50, y: 700, size: 12, font });
  page.drawText("White PO-999", {
    x: 50,
    y: 680,
    size: 12,
    font,
    color: rgb(1, 1, 1),
  });
  page.drawText("Pale 0.99", {
    x: 50,
    y: 660,
    size: 12,
    font,
    color: rgb(0.99, 0.99, 0.99),
  });
  page.drawText("Tiny PO-777", { x: 50, y: 640, size: 1, font });
  // Starts on the page and runs off its right edge: mostly outside.
  page.drawText("Half off the page to the right", {
    x: 560,
    y: 620,
    size: 12,
    font,
  });
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
  page.drawText("Invisible mode", { x: 50, y: 600, size: 12, font });
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
  return doc.save(compressed);
}

/** A PDF of this many pages, each with a line of text. */
export async function manyPagesPdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i += 1) {
    doc
      .addPage([595, 842])
      .drawText(`Page ${String(i + 1)}`, { x: 50, y: 780, size: 14, font });
  }
  return doc.save(compressed);
}

/** A page with this many separate text items. */
export async function manyItemsPdf(items: number): Promise<Uint8Array> {
  const { doc, page, font } = await start();
  for (let i = 0; i < items; i += 1) {
    page.drawText("x", {
      x: 10 + (i % 500),
      y: 10 + Math.floor(i / 500),
      size: 5,
      font,
    });
  }
  return doc.save(compressed);
}

/** A token written into a file exactly as given, so that a name can be escaped the way a hostile writer would. */
class RawText extends PDFObject {
  constructor(private readonly text: string) {
    super();
  }
  override clone(): PDFObject {
    return new RawText(this.text);
  }
  override toString(): string {
    return this.text;
  }
  override sizeInBytes(): number {
    return this.text.length;
  }
  override copyBytesInto(buffer: Uint8Array, offset: number): number {
    for (let i = 0; i < this.text.length; i += 1) {
      buffer[offset + i] = this.text.charCodeAt(i);
    }
    return this.text.length;
  }
}

/**
 * How a stream's /Filter is written. Each of these is read by pdf.js as a
 * stream that inflates, and each is one the reader's size check has to see.
 */
export type BombFilter =
  | "plain"
  | "ascii-hex-then-flate"
  | "flate-twice"
  | "escaped-name"
  | "abbreviated"
  | "indirect"
  | "long-dictionary"
  | "obj-in-dictionary"
  | "run-length"
  | "short-key"
  | "bad-adler";

const hexOf = (data: Uint8Array): Buffer =>
  Buffer.from(`${Buffer.from(data).toString("hex")}>`, "latin1");

/** Run-length coding of zeros: 128 at a time, two bytes each. */
function runLengthZeros(bytes: number): Buffer {
  const runs = Math.ceil(bytes / 128);
  const out = Buffer.alloc(runs * 2 + 1);
  for (let i = 0; i < runs; i += 1) out[i * 2] = 129;
  out[runs * 2] = 128;
  return out;
}

/** A Flate stream with its last four bytes (the Adler-32) changed: pdf.js does not check them. */
function withWrongChecksum(data: Uint8Array): Buffer {
  const out = Buffer.from(data);
  out[out.length - 1] = (out[out.length - 1] ?? 0) ^ 0xff;
  return out;
}

/**
 * A page whose content is this many streams, each a few kilobytes that unpack
 * to `bytes` bytes of zeros, with the /Filter written in the given way.
 */
export async function flateBombPdf(
  bytes: number,
  streams = 1,
  filter: BombFilter = "plain",
): Promise<Uint8Array> {
  const { doc, page } = await start();
  const ctx = doc.context;
  const zeros = deflateSync(Buffer.alloc(bytes));
  const make = (): PDFRawStream => {
    switch (filter) {
      case "plain":
        return PDFRawStream.of(ctx.obj({ Filter: "FlateDecode" }), zeros);
      case "ascii-hex-then-flate":
        return PDFRawStream.of(
          ctx.obj({ Filter: ["ASCIIHexDecode", "FlateDecode"] }),
          hexOf(zeros),
        );
      case "flate-twice":
        return PDFRawStream.of(
          ctx.obj({ Filter: ["FlateDecode", "FlateDecode"] }),
          deflateSync(zeros),
        );
      case "escaped-name":
        return PDFRawStream.of(
          ctx.obj({ Filter: new RawText("/Flate#44ecode") }),
          zeros,
        );
      case "abbreviated":
        return PDFRawStream.of(ctx.obj({ Filter: "Fl" }), zeros);
      case "indirect":
        return PDFRawStream.of(
          ctx.obj({ Filter: ctx.register(PDFName.of("FlateDecode")) }),
          zeros,
        );
      case "long-dictionary":
        // The filter comes first and ten thousand bytes of padding after it.
        return PDFRawStream.of(
          ctx.obj({
            Filter: "FlateDecode",
            Padding: PDFString.of("x".repeat(10_000)),
          }),
          zeros,
        );
      case "obj-in-dictionary":
        return PDFRawStream.of(
          ctx.obj({
            Filter: "FlateDecode",
            Note: PDFString.of("a stream is an obj"),
          }),
          zeros,
        );
      case "run-length":
        return PDFRawStream.of(
          ctx.obj({ Filter: "RunLengthDecode" }),
          runLengthZeros(bytes),
        );
      case "short-key":
        // pdf.js reads /F before /Filter, for every stream and not only inline images.
        return PDFRawStream.of(ctx.obj({ F: "FlateDecode" }), zeros);
      case "bad-adler":
        return PDFRawStream.of(
          ctx.obj({ Filter: "FlateDecode" }),
          withWrongChecksum(zeros),
        );
    }
  };
  const refs = Array.from({ length: streams }, () => ctx.register(make()));
  page.node.set(PDFName.of("Contents"), ctx.obj(refs));
  return doc.save(plainObjects);
}

/**
 * How the object stream that holds a Launch action is written. The plain one
 * is what a polite writer produces; each other is a way to keep the first
 * filter and the scan from opening it, while a reader still would.
 */
export type HiddenStreamKind =
  | "plain"
  | "escaped-type"
  | "escaped-filter"
  | "indirect-filter"
  | "ascii-hex-then-flate"
  | "no-type"
  | "unfiltered"
  | "space-after-stream"
  | "predictor"
  | "bad-adler";

/**
 * The PNG "up" predictor (12) as a writer applies it, so that the packed bytes
 * are differences and the name only shows once a reader undoes them.
 */
function pngUpPredicted(data: Buffer, columns: number): Buffer {
  const rows = Math.ceil(data.length / columns);
  const padded = Buffer.concat([
    data,
    Buffer.alloc(rows * columns - data.length, 0x20),
  ]);
  const out = Buffer.alloc(rows * (columns + 1));
  for (let r = 0; r < rows; r += 1) {
    out[r * (columns + 1)] = 2;
    for (let c = 0; c < columns; c += 1) {
      const above = r === 0 ? 0 : (padded[(r - 1) * columns + c] ?? 0);
      out[r * (columns + 1) + 1 + c] =
        ((padded[r * columns + c] ?? 0) - above) & 0xff;
    }
  }
  return out;
}

/** The marker the stream's data carries, so that a test can find it in the bytes. */
const LAUNCH_BODY = "7 0 << /S /Launch /F (calc.exe) >>";

/**
 * A PDF with an object stream, not reached from the file's catalog, whose body
 * is a Launch action. The scan reads names in the whole file, so it must find
 * the action wherever the stream's own dictionary hides it.
 */
export async function launchInObjectStreamPdf(
  kind: HiddenStreamKind,
): Promise<Uint8Array> {
  const { doc } = await start();
  const ctx = doc.context;
  const body = Buffer.from(LAUNCH_BODY, "latin1");
  const packed = deflateSync(body);
  const base = { N: 1, First: 4 };
  const entries = (): { dict: PDFDict; data: Uint8Array } => {
    switch (kind) {
      case "plain":
      case "space-after-stream":
        return {
          dict: ctx.obj({ Type: "ObjStm", ...base, Filter: "FlateDecode" }),
          data: packed,
        };
      case "escaped-type":
        return {
          dict: ctx.obj({
            Type: new RawText("/ObjSt#6d"),
            ...base,
            Filter: "FlateDecode",
          }),
          data: packed,
        };
      case "escaped-filter":
        return {
          dict: ctx.obj({
            Type: "ObjStm",
            ...base,
            Filter: new RawText("/Flate#44ecode"),
          }),
          data: packed,
        };
      case "indirect-filter":
        return {
          dict: ctx.obj({
            Type: "ObjStm",
            ...base,
            Filter: ctx.register(PDFName.of("FlateDecode")),
          }),
          data: packed,
        };
      case "ascii-hex-then-flate":
        return {
          dict: ctx.obj({
            Type: "ObjStm",
            ...base,
            Filter: ["ASCIIHexDecode", "FlateDecode"],
          }),
          data: hexOf(packed),
        };
      case "no-type":
        return {
          dict: ctx.obj({ ...base, Filter: "FlateDecode" }),
          data: packed,
        };
      case "unfiltered":
        return { dict: ctx.obj({ Type: "ObjStm", ...base }), data: body };
      case "predictor":
        return {
          dict: ctx.obj({
            Type: "ObjStm",
            ...base,
            Filter: "FlateDecode",
            DecodeParms: ctx.obj({ Predictor: 12, Columns: 5 }),
          }),
          data: deflateSync(pngUpPredicted(body, 5)),
        };
      case "bad-adler":
        return {
          dict: ctx.obj({ Type: "ObjStm", ...base, Filter: "FlateDecode" }),
          data: withWrongChecksum(packed),
        };
    }
  };
  const { dict, data } = entries();
  ctx.register(PDFRawStream.of(dict, data));
  const saved = await doc.save(plainObjects);
  if (kind !== "space-after-stream") return saved;
  // The keyword followed by a space before the line end: pdf.js reads it as a stream.
  const text = Buffer.from(saved).toString("latin1");
  const at = text.indexOf("/ObjStm");
  const keyword = text.indexOf("stream\n", at);
  return new Uint8Array(
    Buffer.from(
      `${text.slice(0, keyword)}stream \n${text.slice(keyword + 7)}`,
      "latin1",
    ),
  );
}

/** "Quantity 10" in black, then "00" in white where it ends: pdf.js reads the two as one item. */
export async function whiteDigitsAppendedPdf(): Promise<Uint8Array> {
  const { doc, page, font } = await start();
  const visible = "Quantity 10";
  const size = 12;
  page.drawText(visible, { x: 50, y: 700, size, font });
  page.drawText("00", {
    x: 50 + font.widthOfTextAtSize(visible, size),
    y: 700,
    size,
    font,
    color: rgb(1, 1, 1),
  });
  return doc.save(plainObjects);
}

/** One run of black and one of text in the invisible render mode, joined in one item. */
export async function invisibleDigitsAppendedPdf(): Promise<Uint8Array> {
  const { doc, page, font } = await start();
  const visible = "Quantity 10";
  const size = 12;
  page.drawText(visible, { x: 50, y: 700, size, font });
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
  page.drawText("00", {
    x: 50 + font.widthOfTextAtSize(visible, size),
    y: 700,
    size,
    font,
  });
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
  return doc.save(plainObjects);
}

/**
 * This many glyphs drawn off the right edge of the page (pdf.js leaves them
 * out of the text, but they are in the operator list), then white text, then
 * a black line.
 */
export async function offPageFillerThenWhitePdf(
  fillerGlyphs: number,
): Promise<Uint8Array> {
  const { doc, page, font } = await start();
  page.drawText("x".repeat(fillerGlyphs), { x: 900, y: 500, size: 12, font });
  page.drawText("SECRET 9999", {
    x: 50,
    y: 400,
    size: 12,
    font,
    color: rgb(1, 1, 1),
  });
  page.drawText("visible", { x: 50, y: 300, size: 12, font });
  return doc.save(plainObjects);
}

/** A page turned a quarter turn, with one line of text at a known place. */
export async function rotatedPagePdf(
  turn: 90 | 180 | 270,
): Promise<Uint8Array> {
  const { doc, page } = await start();
  page.setRotation(degrees(turn));
  return doc.save(plainObjects);
}

/** A page whose crop box runs from x 100 to 500, with a string inside it and one across its right edge. */
export async function croppedPagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText("INSIDE CROP", { x: 150, y: 700, size: 12, font });
  page.drawText("Straddles the crop edge", { x: 420, y: 600, size: 12, font });
  page.setCropBox(100, 0, 400, 842);
  return doc.save(plainObjects);
}

/** What goes wrong with a PDF that is active, by what it holds. */
export type ActiveKind =
  | "names-javascript"
  | "open-action-javascript"
  | "open-action-launch"
  | "catalog-additional-actions"
  | "page-additional-actions"
  | "widget-javascript"
  | "link-launch"
  | "link-submit-form"
  | "attachment"
  | "file-attachment-annotation"
  | "xfa";

const js = (source: string) => ({ S: "JavaScript", JS: PDFString.of(source) });

/**
 * A PDF with one kind of active content, written through pdf-lib's low-level
 * context. `useObjectStreams` hides the names inside a compressed stream, where
 * the upload's first filter cannot see them.
 */
export async function activePdf(
  kind: ActiveKind,
  { useObjectStreams = true }: { useObjectStreams?: boolean } = {},
): Promise<Uint8Array> {
  const { doc, page } = await start();
  const ctx = doc.context;
  const catalog = doc.catalog;
  const annotate = (annotation: PDFDict): void => {
    page.node.set(PDFName.of("Annots"), ctx.obj([ctx.register(annotation)]));
  };
  switch (kind) {
    case "names-javascript": {
      const names = ctx.obj({
        JavaScript: ctx.obj({
          Names: [
            PDFString.of("run"),
            ctx.register(ctx.obj(js("app.alert(1)"))),
          ],
        }),
      });
      catalog.set(PDFName.of("Names"), ctx.register(names));
      break;
    }
    case "open-action-javascript":
      catalog.set(
        PDFName.of("OpenAction"),
        ctx.register(ctx.obj(js("app.alert(2)"))),
      );
      break;
    case "open-action-launch":
      catalog.set(
        PDFName.of("OpenAction"),
        ctx.register(ctx.obj({ S: "Launch", F: PDFString.of("calc.exe") })),
      );
      break;
    case "catalog-additional-actions":
      catalog.set(PDFName.of("AA"), ctx.obj({ WC: ctx.obj(js("x")) }));
      break;
    case "page-additional-actions":
      page.node.set(PDFName.of("AA"), ctx.obj({ O: ctx.obj(js("x")) }));
      break;
    case "widget-javascript": {
      const field = ctx.obj({
        Type: "Annot",
        Subtype: "Widget",
        FT: "Btn",
        T: PDFString.of("button"),
        Rect: [10, 10, 60, 30],
        AA: ctx.obj({ U: ctx.obj(js("app.alert(3)")) }),
      });
      const ref = ctx.register(field);
      page.node.set(PDFName.of("Annots"), ctx.obj([ref]));
      catalog.set(
        PDFName.of("AcroForm"),
        ctx.register(ctx.obj({ Fields: [ref] })),
      );
      break;
    }
    case "link-launch":
      annotate(
        ctx.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [10, 10, 100, 100],
          A: ctx.obj({ S: "Launch", F: PDFString.of("calc.exe") }),
        }),
      );
      break;
    case "link-submit-form":
      annotate(
        ctx.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [10, 10, 100, 100],
          A: ctx.obj({
            S: "SubmitForm",
            F: PDFString.of("http://example.test"),
          }),
        }),
      );
      break;
    case "attachment":
      await doc.attach(new TextEncoder().encode("hello"), "note.txt", {
        mimeType: "text/plain",
      });
      break;
    case "file-attachment-annotation": {
      const data = ctx.flateStream(new TextEncoder().encode("hi"), {
        Type: "EmbeddedFile",
      });
      const spec = ctx.register(
        ctx.obj({
          Type: "Filespec",
          F: PDFString.of("note.txt"),
          EF: ctx.obj({ F: ctx.register(data) }),
        }),
      );
      annotate(
        ctx.obj({
          Type: "Annot",
          Subtype: "FileAttachment",
          Rect: [10, 10, 30, 30],
          FS: spec,
        }),
      );
      break;
    }
    case "xfa": {
      const xml = ctx.flateStream(
        new TextEncoder().encode(
          "<xdp:xdp xmlns:xdp='http://ns.adobe.com/xdp/'/>",
        ),
      );
      const xfa = PDFArray.withContext(ctx);
      xfa.push(PDFString.of("template"));
      xfa.push(ctx.register(xml));
      const form = ctx.obj({ Fields: [] });
      form.set(PDFName.of("XFA"), xfa);
      catalog.set(PDFName.of("AcroForm"), ctx.register(form));
      break;
    }
  }
  return doc.save(useObjectStreams ? compressed : plainObjects);
}

export type WhiteTextKind =
  | "on-dark-rectangle"
  | "on-page"
  | "half-covered"
  | "rectangle-after"
  | "clipped-rectangle"
  | "transparent-rectangle"
  | "light-grey-rectangle"
  | "scaled-rectangle"
  | "over-image"
  | "white-over-dark-rectangle"
  | "dark-rectangle-and-thin-line"
  | "white-line-over-dark-rectangle"
  | "white-image-over-dark-rectangle"
  | "dark-rectangle-in-form"
  | "white-form-over-dark-rectangle"
  | "dark-rectangle-with-border"
  | "dark-rectangle-filled-then-stroked"
  | "dark-rectangle-in-hidden-layer"
  | "dark-rectangle-in-shown-layer"
  | "white-stroked-glyphs-over-dark-rectangle"
  | "white-type3-glyphs-over-dark-rectangle"
  | "white-type3-glyphs-set-through-a-graphics-state"
  | "dark-rectangle-under-transfer-function"
  | "dark-rectangle-under-transfer-function-then-opacity"
  | "dark-rectangle-in-rotated-matrix"
  | "dark-rectangle-then-pattern-fill";

/** The white words of every `whiteTextPdf`, placed at x 50, baseline 700, 12 pt. */
export const WHITE_WORDS = "White PO-4242";

/** A small opaque PNG, written by hand so that no image library is needed. */
function pngOf(r: number, g: number, b: number): Uint8Array {
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.from([0, r, g, b]);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(row)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

/** A form XObject (an embedded page) of this size, filled edge to edge with one colour. */
async function embeddedBand(
  doc: PDFDocument,
  color: ReturnType<typeof rgb>,
): Promise<Awaited<ReturnType<PDFDocument["embedPdf"]>>[number]> {
  const source = await PDFDocument.create();
  const sourcePage = source.addPage([300, 30]);
  sourcePage.drawRectangle({ x: 0, y: 0, width: 300, height: 30, color });
  const [embedded] = await doc.embedPdf(await source.save(plainObjects));
  if (embedded === undefined) throw new Error("the page was not embedded");
  return embedded;
}

const SQUARE = "0 0 1000 1000 re f";

/** A name in the page's resource dictionary, under `category` (Font, ExtGState, Pattern, Properties). */
function addResource(
  page: PDFPage,
  category: string,
  name: string,
  target: PDFObject,
): void {
  const resources = page.node.normalizedEntries().Resources;
  const key = PDFName.of(category);
  const existing = resources.lookupMaybe(key, PDFDict);
  const dict = existing ?? page.doc.context.obj({});
  if (existing === undefined) resources.set(key, dict);
  dict.set(PDFName.of(name), target);
}

/** A Type 3 font whose one glyph, "a", is a white square filling its em. */
function whiteType3Font(doc: PDFDocument): PDFObject {
  const ctx = doc.context;
  const glyph = ctx.register(
    ctx.flateStream(new TextEncoder().encode(`1000 0 d0 1 1 1 rg ${SQUARE}`)),
  );
  return ctx.register(
    ctx.obj({
      Type: "Font",
      Subtype: "Type3",
      FontBBox: [0, 0, 1000, 1000],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: ctx.obj({ a: glyph }),
      Encoding: ctx.obj({ Type: "Encoding", Differences: [97, "a"] }),
      FirstChar: 97,
      LastChar: 97,
      Widths: [1000],
      Resources: ctx.obj({}),
    }),
  );
}

/** A transfer function that turns every colour white. */
const whiteTransfer = (doc: PDFDocument): PDFObject =>
  doc.context.obj({
    FunctionType: 2,
    Domain: [0, 1],
    C0: [1],
    C1: [1],
    N: 1,
  });

/**
 * White text on a page, with what is painted under it set by `kind`. The dark
 * band is 300 by 30 points around the text, painted before it unless the kind
 * says otherwise.
 */
export async function whiteTextPdf(kind: WhiteTextKind): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = 12;
  const width = font.widthOfTextAtSize(WHITE_WORDS, size);
  const dark = rgb(0.05, 0.1, 0.3);
  const band = { x: 40, y: 690, width: 300, height: 30, color: dark };
  const white = (): void => {
    page.drawText(WHITE_WORDS, {
      x: 50,
      y: 700,
      size,
      font,
      color: rgb(1, 1, 1),
    });
  };

  switch (kind) {
    case "on-dark-rectangle":
      page.drawRectangle(band);
      white();
      break;
    case "on-page":
      white();
      break;
    case "half-covered":
      // Reaches the middle of the words: about half of the text's box.
      page.drawRectangle({ ...band, width: 10 + width / 2 });
      white();
      break;
    case "rectangle-after":
      white();
      page.drawRectangle(band);
      break;
    case "clipped-rectangle":
      page.pushOperators(
        pushGraphicsState(),
        rectangle(40, 690, 300, 30),
        clip(),
        endPath(),
      );
      page.drawRectangle(band);
      page.pushOperators(popGraphicsState());
      white();
      break;
    case "transparent-rectangle":
      page.drawRectangle({ ...band, opacity: 0 });
      white();
      break;
    case "light-grey-rectangle":
      page.drawRectangle({ ...band, color: rgb(0.933, 0.933, 0.933) });
      white();
      break;
    case "scaled-rectangle":
      // 150 by 15 at (15, 335) under a doubling and a shift is the band above.
      page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(2, 0, 0, 2, 10, 20),
      );
      page.drawRectangle({
        x: 15,
        y: 335,
        width: 150,
        height: 15,
        color: dark,
      });
      page.pushOperators(popGraphicsState());
      white();
      break;
    case "over-image":
      page.drawImage(await doc.embedPng(pngOf(10, 20, 80)), band);
      white();
      break;
    case "white-image-over-dark-rectangle":
      page.drawRectangle(band);
      page.drawImage(await doc.embedPng(pngOf(255, 255, 255)), band);
      white();
      break;
    case "dark-rectangle-in-form":
      page.drawPage(await embeddedBand(doc, dark), band);
      white();
      break;
    case "white-form-over-dark-rectangle":
      page.drawRectangle(band);
      page.drawPage(await embeddedBand(doc, rgb(1, 1, 1)), band);
      white();
      break;
    case "white-over-dark-rectangle":
      page.drawRectangle(band);
      page.drawRectangle({ ...band, color: rgb(1, 1, 1) });
      white();
      break;
    case "white-line-over-dark-rectangle":
      // A stroke is not a fill, but 40 points of white across the band hides it.
      page.drawRectangle(band);
      page.drawLine({
        start: { x: 40, y: 705 },
        end: { x: 340, y: 705 },
        thickness: 40,
        color: rgb(1, 1, 1),
      });
      white();
      break;
    case "dark-rectangle-with-border":
      page.drawRectangle({
        ...band,
        borderColor: rgb(0.5, 0.5, 0.5),
        borderWidth: 1,
      });
      white();
      break;
    case "dark-rectangle-filled-then-stroked":
      // The same rectangle twice, once as a fill and once as a stroke, so that
      // the stroke has a later place in the painting order than the fill.
      page.pushOperators(
        pushGraphicsState(),
        setFillingRgbColor(0.05, 0.1, 0.3),
        setStrokingRgbColor(0.5, 0.5, 0.5),
        setLineWidth(1),
        rectangle(40, 690, 300, 30),
        fill(),
        rectangle(40, 690, 300, 30),
        stroke(),
        popGraphicsState(),
      );
      white();
      break;
    case "dark-rectangle-in-hidden-layer":
    case "dark-rectangle-in-shown-layer": {
      const ctx = doc.context;
      const layer = ctx.register(
        ctx.obj({ Type: "OCG", Name: PDFString.of("Band") }),
      );
      const hidden = kind === "dark-rectangle-in-hidden-layer";
      doc.catalog.set(
        PDFName.of("OCProperties"),
        ctx.obj({
          OCGs: [layer],
          D: ctx.obj(hidden ? { OFF: [layer] } : { ON: [layer] }),
        }),
      );
      addResource(page, "Properties", "MC0", layer);
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
          PDFName.of("OC"),
          PDFName.of("MC0"),
        ]),
      );
      page.drawRectangle(band);
      page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent, []));
      white();
      break;
    }
    case "white-stroked-glyphs-over-dark-rectangle":
      // One dot, stroked in white with a line 400 points wide, wipes the page.
      // It sits on a row of its own, away from the white words: on their row it
      // would also be read as lying on them (squeezed_text), which another test owns.
      page.drawRectangle(band);
      page.pushOperators(
        pushGraphicsState(),
        setStrokingRgbColor(1, 1, 1),
        setLineWidth(400),
        setTextRenderingMode(TextRenderingMode.FillAndOutline),
      );
      page.drawText(".", {
        x: 100,
        y: 600,
        size: 10,
        font,
        color: rgb(1, 1, 1),
      });
      page.pushOperators(popGraphicsState());
      white();
      break;
    case "white-type3-glyphs-over-dark-rectangle":
      // A Type 3 glyph is a small program: here a white square of 400 points,
      // set on a row of its own for the reason given at the stroked glyph.
      page.drawRectangle(band);
      addResource(page, "Font", "T3", whiteType3Font(doc));
      page.pushOperators(
        beginText(),
        PDFOperator.of(PDFOperatorNames.SetFontAndSize, [
          PDFName.of("T3"),
          PDFNumber.of(400),
        ]),
        moveText(0, 500),
        showText(PDFHexString.of("61")),
        endText(),
      );
      white();
      break;
    case "white-type3-glyphs-set-through-a-graphics-state": {
      // The same white square, its font set by an ExtGState's /Font entry
      // after a Tf that names an ordinary font: a pass that read only Tf
      // would take the square for Helvetica.
      page.drawRectangle(band);
      const ctx = doc.context;
      addResource(
        page,
        "Font",
        "H1",
        ctx.register(
          ctx.obj({
            Type: "Font",
            Subtype: "Type1",
            BaseFont: "Helvetica",
            Encoding: "WinAnsiEncoding",
          }),
        ),
      );
      addResource(
        page,
        "ExtGState",
        "G3",
        ctx.register(
          ctx.obj({ Type: "ExtGState", Font: [whiteType3Font(doc), 400] }),
        ),
      );
      page.pushOperators(
        beginText(),
        PDFOperator.of(PDFOperatorNames.SetFontAndSize, [
          PDFName.of("H1"),
          PDFNumber.of(400),
        ]),
        PDFOperator.of(PDFOperatorNames.SetGraphicsStateParams, [
          PDFName.of("G3"),
        ]),
        moveText(0, 500),
        showText(PDFHexString.of("61")),
        endText(),
      );
      white();
      break;
    }
    case "dark-rectangle-under-transfer-function":
    case "dark-rectangle-under-transfer-function-then-opacity": {
      // The transfer function paints the dark rectangle white.
      const ctx = doc.context;
      addResource(
        page,
        "ExtGState",
        "G1",
        ctx.register(ctx.obj({ Type: "ExtGState", TR2: whiteTransfer(doc) })),
      );
      addResource(
        page,
        "ExtGState",
        "G2",
        ctx.register(ctx.obj({ Type: "ExtGState", ca: 1 })),
      );
      const gs = (name: string): PDFOperator =>
        PDFOperator.of(PDFOperatorNames.SetGraphicsStateParams, [
          PDFName.of(name),
        ]);
      page.pushOperators(pushGraphicsState(), gs("G1"));
      if (kind === "dark-rectangle-under-transfer-function-then-opacity") {
        page.pushOperators(gs("G2"));
      }
      page.drawRectangle(band);
      page.pushOperators(popGraphicsState());
      white();
      break;
    }
    case "dark-rectangle-in-rotated-matrix": {
      // 300 by 30, turned 45 degrees about (40, 500): a diagonal strip whose
      // bounding box reaches the text at (50, 700), though the strip does not.
      const turn = Math.SQRT1_2;
      page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(turn, turn, -turn, turn, 40, 500),
      );
      page.drawRectangle({ x: 0, y: 0, width: 300, height: 30, color: dark });
      page.pushOperators(popGraphicsState());
      white();
      break;
    }
    case "dark-rectangle-then-pattern-fill": {
      // The band is dark, then a pattern that paints white fills the same box,
      // set with `scn` after a dark `rg`: a stale dark colour must not be read.
      const ctx = doc.context;
      page.drawRectangle(band);
      addResource(
        page,
        "Pattern",
        "P1",
        ctx.register(
          ctx.flateStream(new TextEncoder().encode("1 1 1 rg 0 0 10 10 re f"), {
            PatternType: 1,
            PaintType: 1,
            TilingType: 1,
            BBox: [0, 0, 10, 10],
            XStep: 10,
            YStep: 10,
            Resources: ctx.obj({}),
          }),
        ),
      );
      page.pushOperators(
        pushGraphicsState(),
        setFillingRgbColor(0.05, 0.1, 0.3),
        PDFOperator.of(PDFOperatorNames.NonStrokingColorspace, [
          PDFName.of("Pattern"),
        ]),
        PDFOperator.of(PDFOperatorNames.NonStrokingColorN, [PDFName.of("P1")]),
        rectangle(40, 690, 300, 30),
        fill(),
        popGraphicsState(),
      );
      white();
      break;
    }
    case "dark-rectangle-and-thin-line":
      page.drawRectangle(band);
      page.drawLine({
        start: { x: 40, y: 705 },
        end: { x: 340, y: 705 },
        thickness: 0.5,
        color: rgb(0.5, 0.5, 0.5),
      });
      white();
      break;
  }
  page.drawText("Black line", { x: 50, y: 600, size, font });
  return doc.save(plainObjects);
}

/** This many small squares in a corner, then a dark band with white text on it. */
export async function whiteTextAmongShapesPdf(
  squares: number,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 0; n < squares; n += 1) {
    page.drawRectangle({
      x: 500 + (n % 50),
      y: 100 + Math.floor(n / 50),
      width: 1,
      height: 1,
      color: rgb(0.5, 0.5, 0.5),
    });
  }
  page.drawRectangle({
    x: 40,
    y: 690,
    width: 300,
    height: 30,
    color: rgb(0.05, 0.1, 0.3),
  });
  page.drawText(WHITE_WORDS, {
    x: 50,
    y: 700,
    size: 12,
    font,
    color: rgb(1, 1, 1),
  });
  return doc.save(plainObjects);
}

/** A link annotation with the flags /F 4 (print), written before the page's plain Flate content stream. */
export async function annotationFlagPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  // Registered first, so that it is written before the content stream and
  // sits in the text the structure scan reads ahead of that stream.
  const link = ctx.register(
    ctx.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [10, 10, 100, 100],
      Border: [0, 0, 0],
      F: 4,
    }),
  );
  const page = doc.addPage([595, 842]);
  page.node.set(PDFName.of("Annots"), ctx.obj([link]));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Purchase order PO-1234", { x: 50, y: 780, size: 14, font });
  return doc.save(plainObjects);
}

const latin1 = (text: string): Buffer => Buffer.from(text, "latin1");

/** A whole file from its objects (the body of object 1, 2, ...), with a right cross-reference table. */
function handMadePdf(objects: Buffer[]): Uint8Array {
  const parts: Buffer[] = [latin1("%PDF-1.4\n")];
  const offsets: number[] = [];
  let position = parts[0]?.length ?? 0;
  objects.forEach((body, index) => {
    offsets.push(position);
    const object = Buffer.concat([
      latin1(`${String(index + 1)} 0 obj\n`),
      body,
      latin1("\nendobj\n"),
    ]);
    parts.push(object);
    position += object.length;
  });
  const rows = offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  parts.push(
    latin1(
      `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${rows}` +
        `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\n` +
        `startxref\n${String(position)}\n%%EOF\n`,
    ),
  );
  return new Uint8Array(Buffer.concat(parts));
}

/** One page whose content is object 4, written by the caller; `extra` follows as objects 5, 6, ... */
function pageWithContent(
  content: Buffer,
  extra: Buffer[] = [],
  catalog = "<< /Type /Catalog /Pages 2 0 R >>",
): Uint8Array {
  return handMadePdf([
    latin1(catalog),
    latin1("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    latin1(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>",
    ),
    content,
    ...extra,
  ]);
}

const adler32 = (...parts: Buffer[]): number => {
  let a = 1;
  let b = 0;
  for (const part of parts) {
    for (const byte of part) {
      a = (a + byte) % 65521;
      b = (b + a) % 65521;
    }
  }
  return ((b << 16) | a) >>> 0;
};

/**
 * A right Flate stream whose first block is stored and holds the bytes
 * "endstream", followed by the payload: an end-of-stream marker that is
 * data, in a stream whose /Length says where it really ends.
 */
function flateWithEndstreamInside(payload: Buffer): Buffer {
  const prefix = latin1("\nendstream\n");
  const stored = Buffer.concat([
    Buffer.from([
      0,
      prefix.length & 0xff,
      prefix.length >> 8,
      ~prefix.length & 0xff,
      (~prefix.length >> 8) & 0xff,
    ]),
    prefix,
  ]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(adler32(prefix, payload));
  return Buffer.concat([
    Buffer.from([0x78, 0x9c]),
    stored,
    deflateRawSync(payload),
    checksum,
  ]);
}

/**
 * A page whose content stream holds the bytes `endstream` before its real end,
 * with a /Length that is written in the stream's dictionary (`direct`) or in
 * an object of its own (`indirect`). pdf.js trusts the length, so it inflates
 * all of it; a scan that cuts the stream at the first marker sees a few bytes.
 */
export function endstreamInDataPdf(
  length: "direct" | "indirect",
  zeros: number,
): Uint8Array {
  const data = flateWithEndstreamInside(Buffer.alloc(zeros));
  const value = length === "direct" ? String(data.length) : "5 0 R";
  return pageWithContent(
    Buffer.concat([
      latin1(`<< /Filter /FlateDecode /Length ${value} >>\nstream\n`),
      data,
      latin1("\nendstream"),
    ]),
    length === "indirect" ? [latin1(String(data.length))] : [],
  );
}

/** How the keyword `stream` is placed after a dictionary. */
export type StreamKeywordLayout = "comment-line" | "same-line-comment";

/**
 * A page whose Flate content stream follows a comment, and whose keyword has
 * text after it on its line. pdf.js skips the comment and the text, and
 * reads the stream; a scan that wants `>>` right before the keyword does not
 * see a stream at all.
 */
export function streamAfterCommentPdf(
  layout: StreamKeywordLayout,
  bytes: number,
): Uint8Array {
  const data = deflateSync(Buffer.alloc(bytes));
  const gap = layout === "comment-line" ? "\n% a note\n" : " % a note\n";
  return pageWithContent(
    Buffer.concat([
      latin1(`<< /Filter /FlateDecode /Length ${String(data.length)} >>${gap}`),
      latin1("stream with words after it\n"),
      data,
      latin1("\nendstream"),
    ]),
  );
}

/**
 * Writings of a stream's dictionary, or of the text before it, that pdf.js
 * reads one way and a plain look at the text reads another. Each one holds the
 * payload through a Flate stage the byte scan has to see.
 */
export type HostileStream =
  | "array-with-reference"
  | "hex-array-with-reference"
  | "comment-in-array"
  | "short-key-comment"
  | "short-key-tight-comment"
  | "filter-nul"
  | "short-key-nul"
  | "length-in-comment"
  | "length-nested"
  | "length-in-string"
  | "length-reference-in-comment"
  | "length-nul"
  | "keyword-in-comment"
  | "keyword-in-comment-after-arrows"
  | "keyword-in-string"
  | "keyword-in-string-after-arrows";

/** The text of the catalog for each way of writing a `stream` that is not one. */
const DECOYS: Partial<Record<HostileStream, string>> = {
  "keyword-in-comment": "<< /Type /Catalog /Pages 2 0 R >>\n% stream",
  "keyword-in-comment-after-arrows":
    "<< /Type /Catalog /Pages 2 0 R >>\n% >> stream",
  "keyword-in-string": "<< /Type /Catalog /Pages 2 0 R /Note (stream\n) >>",
  "keyword-in-string-after-arrows":
    "<< /Type /Catalog /Pages 2 0 R /Note (>> stream\n) >>",
};

/**
 * A page whose one content stream holds `payload`, written in the given way.
 * pdf.js reads every one of them as a stream it inflates (the probe that the
 * tests were written from tried each against the pinned pdf.js).
 */
export function hostileStreamPdf(
  kind: HostileStream,
  payload: Buffer,
): Uint8Array {
  const packed = deflateSync(payload);
  const catalog = DECOYS[kind];
  const stream = (dictionary: string, data: Buffer, extra: Buffer[] = []) =>
    pageWithContent(
      Buffer.concat([
        latin1(`${dictionary}\nstream\n`),
        data,
        latin1("\nendstream"),
      ]),
      extra,
      catalog,
    );
  const inside = flateWithEndstreamInside(payload);
  const length = String(inside.length);
  switch (kind) {
    case "array-with-reference":
      // pdf.js reads the reference as the name it points to: two Flate stages.
      return stream("<< /Filter [/FlateDecode 5 0 R] >>", deflateSync(packed), [
        latin1("/FlateDecode"),
      ]);
    case "hex-array-with-reference":
      return stream("<< /Filter [/ASCIIHexDecode 5 0 R] >>", hexOf(packed), [
        latin1("/FlateDecode"),
      ]);
    case "comment-in-array":
      return stream(
        "<< /Filter [/ASCIIHexDecode % ]\n /FlateDecode ] >>",
        hexOf(packed),
      );
    case "short-key-comment":
      return stream("<< /F %c\n/FlateDecode >>", packed);
    case "short-key-tight-comment":
      return stream("<< /F%c\n/FlateDecode >>", packed);
    case "filter-nul":
      return stream("<< /Filter\0/FlateDecode >>", packed);
    case "short-key-nul":
      return stream("<< /F\0/FlateDecode >>", packed);
    case "length-in-comment":
      return stream(
        `<< /Filter /FlateDecode /Length ${length} >> % /Length 7`,
        inside,
      );
    case "length-nested":
      return stream(
        `<< /Filter /FlateDecode /Length ${length} /X << /Length 7 >> >>`,
        inside,
      );
    case "length-in-string":
      return stream(
        `<< /Filter /FlateDecode /Length ${length} /Info (/Length 7) >>`,
        inside,
      );
    case "length-reference-in-comment":
      // Object 5 is the length, and a comment in object 6 defines it again.
      return stream("<< /Filter /FlateDecode /Length 5 0 R >>", inside, [
        latin1(length),
        latin1("% 5 0 obj 7 endobj"),
      ]);
    case "length-nul":
      // A NUL between the key and its value: pdf.js reads the length.
      return stream(`<< /Filter /FlateDecode /Length\0${length} >>`, inside);
    case "keyword-in-comment":
    case "keyword-in-comment-after-arrows":
    case "keyword-in-string":
    case "keyword-in-string-after-arrows":
      return stream("<< /Filter /FlateDecode >>", packed);
  }
}

/** An object stream that holds a Launch action, as page 1's content, after a decoy keyword. */
export function launchAfterDecoyPdf(
  decoy: "keyword-in-comment" | "keyword-in-string-after-arrows",
): Uint8Array {
  const packed = deflateSync(latin1(LAUNCH_BODY));
  return pageWithContent(
    Buffer.concat([
      latin1(
        `<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${String(packed.length)} >>\nstream\n`,
      ),
      packed,
      latin1("\nendstream"),
    ]),
    [],
    DECOYS[decoy],
  );
}

/** A content stream with an inline image whose data is `data`, written with `filter` (none when empty). */
export function inlineImagePdf(filter: string, data: Buffer): Uint8Array {
  const content = Buffer.concat([
    latin1(
      `q 100 0 0 100 10 10 cm BI /W 10 /H 10 /BPC 8 /CS /G${filter === "" ? "" : ` /F ${filter}`} ID `,
    ),
    data,
    latin1("\nEI Q"),
  ]);
  return pageWithContent(
    Buffer.concat([
      latin1(`<< /Length ${String(content.length)} >>\nstream\n`),
      content,
      latin1("\nendstream"),
    ]),
  );
}

/** How a line of text is set: any of the three operators that change the width of its letters. */
export interface TextTweak {
  /** `Tz`: horizontal scaling, in percent. */
  readonly scaling?: number;
  /** `Tc`: character spacing, in points (negative draws letters on one another). */
  readonly spacing?: number;
  /** The x scale of the text matrix (`Tm`), which pdf.js reads into the item's transform. */
  readonly matrixScale?: number;
  /** Points between the plain words and these, on the line. Default 20, which pdf.js keeps apart. */
  readonly gap?: number;
}

/** The plain words every squeezed-text PDF opens its line with. */
export const PLAIN_WORDS = "Quantity 10";
/** The words that are set with a TextTweak, on the same baseline, 20 points after the plain ones. */
export const TWEAKED_WORDS = "PO-9999";

/**
 * PLAIN_WORDS in plain type, then `words` on the same baseline in the same
 * font and size, set as the tweak says. The gap is wide unless the tweak says
 * otherwise, because pdf.js joins a piece set close behind the one before into
 * the same item (found on 6.5.438: up to about half the font size is joined, 8
 * points at 12 is not), and the item then carries the plain piece's own scale.
 */
export async function tweakedTextPdf(
  words: string,
  tweak: TextTweak,
): Promise<Uint8Array> {
  const { doc, page, font } = await start();
  const size = 12;
  page.drawText(PLAIN_WORDS, { x: 50, y: 700, size, font });
  addResource(page, "Font", "Sq", font.ref);
  const startX =
    50 + font.widthOfTextAtSize(PLAIN_WORDS, size) + (tweak.gap ?? 20);
  const setup: PDFOperator[] = [
    PDFOperator.of(PDFOperatorNames.SetFontAndSize, [
      PDFName.of("Sq"),
      PDFNumber.of(size),
    ]),
    // The matrix goes first: it sets the text position as well as the scale.
    setTextMatrix(tweak.matrixScale ?? 1, 0, 0, 1, startX, 700),
  ];
  if (tweak.scaling !== undefined) {
    setup.push(setCharacterSqueeze(tweak.scaling));
  }
  if (tweak.spacing !== undefined) {
    setup.push(setCharacterSpacing(tweak.spacing));
  }
  page.pushOperators(
    beginText(),
    ...setup,
    showText(font.encodeText(words)),
    endText(),
  );
  return doc.save(plainObjects);
}

/** The three ways to squeeze a line to a sliver, each beside plain text. */
export type SqueezedKind =
  "horizontal-scaling" | "text-matrix" | "negative-spacing";

const SQUEEZES: Readonly<Record<SqueezedKind, TextTweak>> = {
  "horizontal-scaling": { scaling: 5 },
  "text-matrix": { matrixScale: 0.05 },
  "negative-spacing": { spacing: -6.5 },
};

export function squeezedTextPdf(kind: SqueezedKind): Promise<Uint8Array> {
  return tweakedTextPdf(TWEAKED_WORDS, SQUEEZES[kind]);
}

/** Narrow text that an honest file has, and that is not squeezed. */
export type NarrowKind =
  | "thin-letters"
  | "combining-marks"
  | "ligature"
  | "half-width"
  | "tight-spacing";

export const THIN_WORDS = "l i . : ' | 1";
/** Two words, each with one combining acute accent after a letter. */
export const MARKED_WORDS = "Cafe\u0301 Me\u0301tro";
/** Two words that open with the fi ligature, which pdf.js reads as the two letters f and i. */
export const LIGATURE_WORDS = "file final";

/**
 * Text that is narrow for an honest reason, set alone on one line.
 *
 * The marks and the ligature need a font that names those glyphs, and the
 * standard Helvetica of pdf-lib has no code for them: the font here is a plain
 * Helvetica whose encoding puts them at 200 and 201, which is how an old
 * producer writes them, and pdf.js reads their names as U+0301 and U+FB01.
 */
export async function narrowTextPdf(kind: NarrowKind): Promise<Uint8Array> {
  switch (kind) {
    case "half-width":
      return tweakedTextPdf(TWEAKED_WORDS, { scaling: 50 });
    case "tight-spacing":
      // Both of the spacings an honest file uses to fit a word in: pdf.js
      // gives each as one item, a little narrower.
      return tweakedTextPdf(TWEAKED_WORDS, { spacing: -2 });
    case "thin-letters": {
      const { doc, page, font } = await start();
      page.drawText(THIN_WORDS, { x: 50, y: 700, size: 12, font });
      return doc.save(plainObjects);
    }
    case "combining-marks":
    case "ligature": {
      const { doc, page } = await start();
      const marked = doc.context.register(
        doc.context.obj({
          Type: "Font",
          Subtype: "Type1",
          BaseFont: "Helvetica",
          Encoding: {
            Type: "Encoding",
            BaseEncoding: "WinAnsiEncoding",
            Differences: [200, "acutecomb", 201, "fi"],
          },
        }),
      );
      addResource(page, "Font", "Mk", marked);
      page.pushOperators(
        beginText(),
        PDFOperator.of(PDFOperatorNames.SetFontAndSize, [
          PDFName.of("Mk"),
          PDFNumber.of(12),
        ]),
        moveText(50, 700),
        showText(
          PDFHexString.of(
            kind === "combining-marks"
              ? "43616665C8204D65C874726F"
              : "C96C6520C96E616C",
          ),
        ),
        endText(),
      );
      return doc.save(plainObjects);
    }
  }
}

/**
 * A page whose content stream is exactly `content`, with Helvetica as /F1 and
 * a /Fm1 form drawn from `form` when one is given. For the cases a tweak of a
 * line cannot say: a squeeze from the current matrix, a restore, a form.
 * `cropBox` is [left, bottom, right, top] when the page is cut smaller than it
 * is drawn, which pdf.js reads as the edge of the text it keeps.
 */
export async function contentPdf(
  content: string,
  form?: { readonly matrix: string; readonly content: string },
  cropBox?: readonly [number, number, number, number],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  addResource(page, "Font", "F1", font.ref);
  if (form !== undefined) {
    const stream = doc.context.flateStream(
      new TextEncoder().encode(form.content),
      {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 595, 842],
        Matrix: form.matrix
          .trim()
          .split(/\s+/)
          .map((n) => Number(n)),
        Resources: doc.context.obj({
          Font: doc.context.obj({ F1: font.ref }),
        }),
      },
    );
    addResource(page, "XObject", "Fm1", doc.context.register(stream));
  }
  page.node.set(
    PDFName.of("Contents"),
    doc.context.register(
      doc.context.flateStream(new TextEncoder().encode(content)),
    ),
  );
  if (cropBox !== undefined) {
    page.setCropBox(
      cropBox[0],
      cropBox[1],
      cropBox[2] - cropBox[0],
      cropBox[3] - cropBox[1],
    );
  }
  return doc.save(plainObjects);
}

/**
 * A page whose content stream is exactly `content`, set in /F1: a Helvetica
 * whose /Widths say that the capitals advance `capitalWidth` thousandths of a
 * font size and every other letter about as much as a real one. The font
 * dictionary is the file's own say, so a file can give any width it likes.
 */
export function capitalWidthsPdf(
  content: string,
  capitalWidth: number,
): Promise<Uint8Array> {
  const widths: number[] = [];
  for (let code = 32; code <= 126; code += 1) {
    if (code >= 65 && code <= 90) widths.push(capitalWidth);
    else widths.push(code === 32 ? 278 : 556);
  }
  return ownFontPdf(content, () => ({
    FirstChar: 32,
    LastChar: 126,
    Widths: widths,
  }));
}

/**
 * A page whose content stream is exactly `content`, set in /F1: a Helvetica
 * that says its letter "A" stands for the NUL character, as some programs write
 * for a letter they do not know. It is drawn as an A, so a person can read it.
 */
export function nulLetterPdf(content: string): Promise<Uint8Array> {
  return ownFontPdf(content, (doc) => ({
    ToUnicode: doc.context.register(
      doc.context.flateStream(
        new TextEncoder().encode(
          [
            "/CIDInit /ProcSet findresource begin 12 dict begin begincmap",
            "/CMapName /OwnLetters def /CMapType 2 def",
            "1 begincodespacerange <00> <FF> endcodespacerange",
            "1 beginbfchar <41> <0000> endbfchar",
            "endcmap end end",
          ].join("\n"),
        ),
      ),
    ),
  }));
}

/** One page with `content` as its stream and a Helvetica as /F1, whose dictionary holds what `more` says too. */
async function ownFontPdf(
  content: string,
  more: (doc: PDFDocument) => Record<string, number | number[] | PDFRef>,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = doc.context.register(
    doc.context.obj({
      Type: "Font",
      Subtype: "Type1",
      BaseFont: "Helvetica",
      Encoding: "WinAnsiEncoding",
      ...more(doc),
    }),
  );
  addResource(page, "Font", "F1", font);
  page.node.set(
    PDFName.of("Contents"),
    doc.context.register(
      doc.context.flateStream(new TextEncoder().encode(content)),
    ),
  );
  return doc.save(plainObjects);
}
