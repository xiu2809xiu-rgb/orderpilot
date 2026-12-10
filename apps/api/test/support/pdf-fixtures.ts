import { deflateSync } from "node:zlib";
import type { PDFDict } from "pdf-lib";
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  rgb,
  setTextRenderingMode,
  StandardFonts,
  TextRenderingMode,
  type PDFFont,
  type PDFPage,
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

/**
 * A page whose content is this many Flate streams, each a few kilobytes that
 * unpack to `bytes` bytes of zeros.
 */
export async function flateBombPdf(
  bytes: number,
  streams = 1,
): Promise<Uint8Array> {
  const { doc, page } = await start();
  const ctx = doc.context;
  const zeros = deflateSync(Buffer.alloc(bytes));
  const refs = Array.from({ length: streams }, () =>
    ctx.register(PDFRawStream.of(ctx.obj({ Filter: "FlateDecode" }), zeros)),
  );
  page.node.set(PDFName.of("Contents"), ctx.obj(refs));
  return doc.save(compressed);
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
