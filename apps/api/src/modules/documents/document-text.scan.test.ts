import { describe, expect, it, vi } from "vitest";
import {
  PDFDocument,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  moveText,
  setFontAndSize,
  setTextRenderingMode,
  showText,
} from "pdf-lib";
import {
  A4,
  pdfOfPages,
  scanPage,
  place,
  jpegPattern,
  FULL_PAGE,
} from "../../../test/support/scan-pdfs.js";
import type { AppConfig } from "../../config/app-config.js";
import type { Database } from "../../database/database.js";
import type { LlmGateway } from "../ai/llm-gateway.js";
import type { DocumentAuditor } from "./document-auditor.js";
import type { DocumentQueue } from "./document-queue.js";
import type { DocumentStore } from "./document-store.js";
import type { DocumentRecord } from "./document-types.js";
import {
  DocumentTextService,
  scanPageNumbersOf,
} from "./document-text.service.js";
import type { DocumentRepository, RunEnd } from "./document.repository.js";
import { TextLayerIndexer } from "./domain/text-layer-indexer.js";
import { PdfReaderProcess } from "./reader/pdf-reader-process.js";
import type { SheetReaderProcess } from "./reader/sheet-reader-process.js";

// Which pages of a PDF a vision model is shown (ADR 0085): the rule is read off
// real PDFs, made here, through the real reader child and the real indexer.

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const NOW = new Date("2026-12-16T08:00:00.000Z");
const READER = {
  maxPages: 20,
  maxChars: 200_000,
  maxItemsPerPage: 5_000,
  maxStreamBytes: 64 * 1_048_576,
  maxUnpackedBytes: 256 * 1_048_576,
  maxImagePixels: 24_000_000,
  timeoutMs: 20_000,
  heapMb: 256,
};

// Letters only and no spaces: the count of visible characters is the length.
const NINETEEN = "ABCDEFGHIJKLMNOPQRS";
const TWENTY = "ABCDEFGHIJKLMNOPQRST";

async function scanNumbers(
  bytes: Uint8Array,
  reader = new PdfReaderProcess(READER),
): Promise<number[]> {
  const result = await reader.read(bytes);
  if (result.kind !== "read") throw new Error("The reader refused the PDF.");
  return scanPageNumbersOf(
    result.pages,
    new TextLayerIndexer().index(result.pages),
  );
}

describe("which pages of a PDF are scan pages", () => {
  it("sends a page of 19 visible characters with a picture, and not one of 20", async () => {
    const pdf = await pdfOfPages([
      { scan: true, text: NINETEEN },
      { scan: true, text: TWENTY },
    ]);
    expect(await scanNumbers(pdf)).toEqual([1]);
  });

  it("sends a page with a picture and no text, and never a blank page", async () => {
    const pdf = await pdfOfPages([{ scan: true }, {}, { text: "Few" }]);
    // Page 2 has nothing; page 3 has little text and no picture: both are blank.
    expect(await scanNumbers(pdf)).toEqual([1]);
  });

  it("leaves the text pages of a mixed PDF to their text layer and sends only the scans", async () => {
    const pdf = await pdfOfPages([
      { text: "Purchase order PO-1234 for 10 units of part number A-100" },
      { scan: true },
      { text: "Terms and conditions apply to every order placed with us" },
      { scan: true, text: "p. 4" },
    ]);
    expect(await scanNumbers(pdf)).toEqual([2, 4]);
  });

  it("sends a scanned page whose OCR layer is invisible, as the ADR says: hidden text is not text a person sees", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([...A4]);
    const image = await doc.embedJpg(jpegPattern(300, 424));
    place(page, image.ref, { matrix: FULL_PAGE });
    // Thirty letters in text render mode 3 (neither filled nor stroked), which
    // is how a searchable scan carries its recognised text.
    page.pushOperators(
      beginText(),
      setFontAndSize(font.name, 14),
      setTextRenderingMode(TextRenderingMode.Invisible),
      moveText(50, 700),
      showText(font.encodeText("ABCDEFGHIJKLMNOPQRSTUVWXYZABCD")),
      endText(),
    );
    const pdf = await doc.save({ useObjectStreams: false });
    // The text is really read and really hidden: the page is a scan page
    // because of that, not because the text never arrived.
    const read = await new PdfReaderProcess(READER).read(pdf);
    if (read.kind !== "read") throw new Error("The reader refused the PDF.");
    const hidden = new TextLayerIndexer()
      .index(read.pages)
      .flatMap((p) => p.segments)
      .filter((seg) => seg.flags.some((f) => f.flag === "hidden"));
    expect(hidden.length).toBeGreaterThan(0);
    expect(await scanNumbers(pdf)).toEqual([1]);
  });

  it("sends nothing for a PDF with no picture at all, whatever its text", async () => {
    expect(await scanNumbers(await pdfOfPages([{}, { text: "x" }]))).toEqual(
      [],
    );
  });

  it("counts an image pdf.js left out for its size: the page is a scan, not a blank", async () => {
    const pdf = await pdfOfPages([{ scan: true }]);
    const small = new PdfReaderProcess({ ...READER, maxImagePixels: 1_000 });
    expect(await scanNumbers(pdf, small)).toEqual([1]);
  });

  it("counts a picture that lies under a clip as painted", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedJpg(jpegPattern(300, 424));
      place(page, image.ref, { matrix: FULL_PAGE, clipTo: [0, 0, 100, 100] });
    });
    expect(await scanNumbers(pdf)).toEqual([1]);
  });
});

function setup(options: {
  bytes: Uint8Array;
  vision?: boolean;
  maxPages?: number;
}) {
  const document: DocumentRecord = {
    id: ID,
    fileName: "a-private-name.pdf",
    byteSize: options.bytes.length,
    sha256: "a".repeat(64),
    objectKey: "documents/2026/12/x.pdf",
    status: "UPLOADED",
    attested: true,
    attestedById: "u1",
    uploadedById: "u1",
    sessionFamilyId: null,
    dedupeScope: "user:u1",
    createdAt: NOW,
    version: 1,
    visionQueuedAt: null,
    visionStartedAt: null,
    visionFinishedAt: null,
    visionPages: null,
    visionPagesRead: 0,
    reasonCode: null,
    traceId: null,
    runNo: 1,
    retryCount: 0,
    readStartedAt: null,
    readFinishedAt: null,
    fieldsStartedAt: null,
    fieldsFinishedAt: null,
    counts: null,
    objectDeletedAt: null,
    updatedAt: NOW,
    confirmedAt: null,
    confirmedById: null,
    deletedAt: null,
    deletedById: null,
    deleteReasonCode: null,
    classification: null,
    extracted: false,
  };
  const ends: RunEnd[] = [];
  const stored: number[][] = [];
  const queuedPages: number[] = [];
  const repository = {
    findById: vi.fn(() => Promise.resolve(document)),
    claimRun: vi.fn(() =>
      Promise.resolve({ ...document, status: "READING" as const }),
    ),
    lock: vi.fn(() =>
      Promise.resolve({ ...document, status: "READING" as const }),
    ),
    pagesOf: vi.fn(() => Promise.resolve([])),
    insertPages: vi.fn((_id: string, pages: { pageNo: number }[]) => {
      stored.push(pages.map((page) => page.pageNo));
      return Promise.resolve();
    }),
    queueVision: vi.fn((_id: string, _run: number, pages: number) => {
      queuedPages.push(pages);
      return Promise.resolve(true);
    }),
    endRun: vi.fn((_id: string, _run: number, end: RunEnd) => {
      ends.push(end);
      return Promise.resolve(true);
    }),
    endReading: vi.fn(() => Promise.resolve(true)),
  };
  const queue = {
    enqueueVision: vi.fn(() => Promise.resolve(true)),
    enqueueFields: vi.fn(() => Promise.resolve(true)),
  };
  const auditor = {
    notRead: vi.fn(() => Promise.resolve()),
    readFailed: vi.fn(() => Promise.resolve()),
    read: vi.fn(() => Promise.resolve()),
  };
  const service = new DocumentTextService(
    repository as unknown as DocumentRepository,
    { read: () => Promise.resolve(options.bytes) } as unknown as DocumentStore,
    auditor as unknown as DocumentAuditor,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- an abstract DI token used as an interface: a cast to it is stripped by no-unnecessary-type-assertion
    { now: () => NOW },
    {
      transaction: (work: () => Promise<unknown>) => work(),
    } as unknown as Database,
    new PdfReaderProcess(READER),
    { read: vi.fn() } as unknown as SheetReaderProcess,
    queue as unknown as DocumentQueue,
    { readsPictures: options.vision ?? true } as unknown as LlmGateway,
    {
      documents: { vision: { maxPages: options.maxPages ?? 6 } },
    } as unknown as AppConfig,
  );
  return { service, repository, queue, ends, stored, queuedPages, auditor };
}

describe("DocumentTextService.run on a PDF with scan pages (ADR 0085)", () => {
  it("stores the text pages first, queues the vision job for the scan pages only, and ends nothing", async () => {
    const t = setup({
      bytes: await pdfOfPages([
        { text: "Purchase order PO-1234 for 10 units of part number A-100" },
        { scan: true },
        { text: "Terms and conditions apply to every order placed with us" },
        { scan: true },
      ]),
    });
    expect(await t.service.run(ID, 1, "trace")).toBe("queued");
    expect(t.stored).toEqual([[1, 3]]);
    expect(t.queuedPages).toEqual([2]);
    expect(t.queue.enqueueVision).toHaveBeenCalledWith(ID, 1, "trace");
    expect(t.queue.enqueueFields).not.toHaveBeenCalled();
    expect(t.ends).toEqual([]);
  });

  it("stores a blank page of a mixed PDF as a page with no lines, and does not send it", async () => {
    const t = setup({ bytes: await pdfOfPages([{}, { scan: true }]) });
    expect(await t.service.run(ID, 1, "trace")).toBe("queued");
    expect(t.stored).toEqual([[1]]);
    expect(t.queuedPages).toEqual([1]);
  });

  it("stores no page and queues nothing when the upload was deleted while its file was read (ADR 0090)", async () => {
    const t = setup({
      bytes: await pdfOfPages([
        { text: "Purchase order PO-1234 for 10 units of part number A-100" },
        { scan: true },
      ]),
    });
    t.repository.lock.mockResolvedValue({
      id: ID,
      runNo: 2,
      status: "DELETED",
    } as never);
    expect(await t.service.run(ID, 1, "trace")).toBe("skipped");
    expect(t.repository.insertPages).not.toHaveBeenCalled();
    expect(t.repository.queueVision).not.toHaveBeenCalled();
    expect(t.queue.enqueueVision).not.toHaveBeenCalled();
  });

  it("does not store a text page twice when a retry finds it already stored", async () => {
    const t = setup({
      bytes: await pdfOfPages([
        { text: "Purchase order PO-1234 for 10 units of part number A-100" },
        { scan: true },
      ]),
    });
    t.repository.pagesOf.mockResolvedValue([{ pageNo: 1 }] as never);
    expect(await t.service.run(ID, 1, "trace")).toBe("queued");
    expect(t.repository.insertPages).not.toHaveBeenCalled();
    expect(t.queuedPages).toEqual([1]);
  });

  it("ends UNSUPPORTED scan_too_long over the cap, stores nothing and never cuts", async () => {
    const t = setup({
      bytes: await pdfOfPages([{ scan: true }, { scan: true }, { scan: true }]),
      maxPages: 2,
    });
    expect(await t.service.run(ID, 1, "trace")).toBe("unsupported");
    expect(t.ends).toEqual([
      expect.objectContaining({
        status: "UNSUPPORTED",
        reasonCode: "scan_too_long",
      }),
    ]);
    expect(t.repository.insertPages).not.toHaveBeenCalled();
    expect(t.repository.queueVision).not.toHaveBeenCalled();
  });

  it("reads exactly as many scan pages as the cap allows", async () => {
    const t = setup({
      bytes: await pdfOfPages([{ scan: true }, { scan: true }]),
      maxPages: 2,
    });
    expect(await t.service.run(ID, 1, "trace")).toBe("queued");
    expect(t.queuedPages).toEqual([2]);
  });

  it("keeps today's ending for a PDF whose pages are all blank: no_text_layer", async () => {
    const t = setup({ bytes: await pdfOfPages([{}, {}]) });
    expect(await t.service.run(ID, 1, "trace")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({ reasonCode: "no_text_layer" });
    expect(t.repository.queueVision).not.toHaveBeenCalled();
  });

  it("with the mock provider a scanned PDF ends as it always did, and nothing is queued", async () => {
    const t = setup({
      bytes: await pdfOfPages([{ scan: true }]),
      vision: false,
    });
    expect(await t.service.run(ID, 1, "trace")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({ reasonCode: "no_text_layer" });
    expect(t.queue.enqueueVision).not.toHaveBeenCalled();
  });

  it("reads a PDF with a text layer from its text, without a vision job", async () => {
    const t = setup({
      bytes: await pdfOfPages([
        { text: "Purchase order PO-1234 for 10 units of part number A-100" },
      ]),
    });
    expect(await t.service.run(ID, 1, "trace")).toBe("read");
    expect(t.queue.enqueueVision).not.toHaveBeenCalled();
    expect(t.queue.enqueueFields).toHaveBeenCalled();
  });
});
