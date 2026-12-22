import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { Database } from "../../database/database.js";
import type { LlmGateway } from "../ai/llm-gateway.js";
import type { DocumentAuditor } from "./document-auditor.js";
import type { DocumentQueue } from "./document-queue.js";
import type { DocumentStore } from "./document-store.js";
import type { DocumentRecord } from "./document-types.js";
import { DocumentTextService } from "./document-text.service.js";
import type { DocumentRepository, RunEnd } from "./document.repository.js";
import type { PdfReaderProcess } from "./reader/pdf-reader-process.js";
import type { SheetReaderProcess } from "./reader/sheet-reader-process.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const NOW = new Date("2026-12-16T08:00:00.000Z");

const record = (over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  id: ID,
  fileName: "a-private-name.png",
  byteSize: 1000,
  sha256: "a".repeat(64),
  objectKey: "documents/2026/12/x.png",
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
  ...over,
});

function setup(options: { document?: DocumentRecord; vision?: boolean } = {}) {
  const document = options.document ?? record();
  const ends: RunEnd[] = [];
  const order: string[] = [];
  const repository = {
    findById: vi.fn(() => Promise.resolve(document)),
    claimRun: vi.fn(() => {
      order.push("claim");
      return Promise.resolve({ ...document, status: "READING" as const });
    }),
    queueVision: vi.fn(() => {
      order.push("queue-row");
      return Promise.resolve(true);
    }),
    endRun: vi.fn((_id: string, _run: number, end: RunEnd) => {
      ends.push(end);
      return Promise.resolve(true);
    }),
  };
  const queue = {
    enqueueVision: vi.fn(() => {
      order.push("enqueue");
      return Promise.resolve(true);
    }),
    enqueueFields: vi.fn(),
  };
  const auditor = {
    notRead: vi.fn(() => Promise.resolve()),
    readFailed: vi.fn(() => Promise.resolve()),
  };
  const store = { read: vi.fn() };
  const pdf = { read: vi.fn() };
  const sheets = { read: vi.fn() };
  const service = new DocumentTextService(
    repository as unknown as DocumentRepository,
    store as unknown as DocumentStore,
    auditor as unknown as DocumentAuditor,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- an abstract DI token used as an interface: a cast to it is stripped by no-unnecessary-type-assertion
    { now: () => NOW },
    {
      transaction: (work: () => Promise<unknown>) => work(),
    } as unknown as Database,
    pdf as unknown as PdfReaderProcess,
    sheets as unknown as SheetReaderProcess,
    queue as unknown as DocumentQueue,
    { readsPictures: options.vision ?? true } as unknown as LlmGateway,
    { documents: { vision: { maxPages: 6 } } } as unknown as AppConfig,
  );
  return { service, repository, queue, ends, order, store, pdf, sheets };
}

describe("DocumentTextService.run on a picture (ADR 0085)", () => {
  it.each(["png", "jpeg"] as const)(
    "hands a %s to the vision job after the claim, one picture, and opens nothing itself",
    async (kind) => {
      const t = setup({
        document: record({
          objectKey: `documents/2026/12/x.${kind === "jpeg" ? "jpg" : kind}`,
        }),
      });
      expect(await t.service.run(ID, 1, "trace")).toBe("queued");
      expect(t.order).toEqual(["claim", "queue-row", "enqueue"]);
      expect(t.repository.queueVision).toHaveBeenCalledWith(ID, 1, 1, NOW);
      expect(t.queue.enqueueVision).toHaveBeenCalledWith(ID, 1, "trace");
      expect(t.store.read).not.toHaveBeenCalled();
      expect(t.pdf.read).not.toHaveBeenCalled();
      expect(t.ends).toEqual([]);
    },
  );

  it("ends UNSUPPORTED needs_vision with the mock, before any claim and with nothing opened or queued", async () => {
    const t = setup({ vision: false });
    expect(await t.service.run(ID, 1, "trace")).toBe("unsupported");
    expect(t.ends).toEqual([
      expect.objectContaining({
        status: "UNSUPPORTED",
        reasonCode: "needs_vision",
      }),
    ]);
    expect(t.repository.claimRun).not.toHaveBeenCalled();
    expect(t.store.read).not.toHaveBeenCalled();
    expect(t.queue.enqueueVision).not.toHaveBeenCalled();
  });

  it("ends a picture nobody stated to be synthetic as not_attested, before the provider is even asked", async () => {
    const t = setup({ document: record({ attested: false }) });
    expect(await t.service.run(ID, 1, "trace")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({ reasonCode: "not_attested" });
    expect(t.repository.claimRun).not.toHaveBeenCalled();
    expect(t.queue.enqueueVision).not.toHaveBeenCalled();
  });

  it("does nothing for a job of another run", async () => {
    const t = setup();
    expect(await t.service.run(ID, 2, "trace")).toBe("skipped");
    expect(t.repository.claimRun).not.toHaveBeenCalled();
  });

  it("adds no vision job when the claim or the marking found the row moved", async () => {
    const t = setup();
    t.repository.queueVision.mockResolvedValueOnce(false);
    expect(await t.service.run(ID, 1, "trace")).toBe("skipped");
    expect(t.queue.enqueueVision).not.toHaveBeenCalled();
    t.repository.claimRun.mockResolvedValueOnce(null as never);
    expect(await t.service.run(ID, 1, "trace")).toBe("skipped");
  });
});
