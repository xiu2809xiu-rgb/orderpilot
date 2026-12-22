import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { Database } from "../../database/database.js";
import {
  ScriptedProvider,
  answer,
  harness,
} from "../../../test/support/gateway-harness.js";
import { AiProviderError } from "../ai/domain/ai-errors.js";
import type { DocumentAuditor } from "./document-auditor.js";
import type { DocumentQueue } from "./document-queue.js";
import type { DocumentStore } from "./document-store.js";
import type { DocumentRecord } from "./document-types.js";
import { DocumentVisionService } from "./document-vision.service.js";
import type { DocumentTextService } from "./document-text.service.js";
import type {
  DocumentRepository,
  RunEnd,
  StoredPage,
} from "./document.repository.js";
import { READ_PAGE_FEATURE } from "./domain/extraction/read-page-prompt.js";
import type { IndexedPage } from "./domain/text-layer.js";
import { ReaderFailedError } from "./reader/pdf-reader-process.js";
import type { PageImageProcess } from "./reader/page-image-process.js";
import type { PageImageResult } from "./reader/page-image-messages.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const NOW = new Date("2026-12-16T08:00:00.000Z");
const PICTURE: PageImageResult = {
  kind: "image",
  image: {
    mediaType: "image/jpeg",
    width: 1000,
    height: 1400,
    sourceWidth: 2000,
    sourceHeight: 2800,
    bytes: new Uint8Array([1, 2, 3, 4]),
  },
};

const record = (over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  id: ID,
  fileName: "a-private-name.png",
  byteSize: 1000,
  sha256: "a".repeat(64),
  objectKey: "documents/2026/12/x.png",
  status: "READING",
  attested: true,
  attestedById: "u1",
  uploadedById: "u1",
  sessionFamilyId: null,
  dedupeScope: "user:u1",
  createdAt: NOW,
  version: 1,
  visionQueuedAt: NOW,
  visionStartedAt: null,
  visionFinishedAt: null,
  visionPages: 1,
  visionPagesRead: 0,
  reasonCode: null,
  traceId: null,
  runNo: 1,
  retryCount: 0,
  readStartedAt: NOW,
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

const line = (text: string, box: number[], legibility = "clear") => ({
  text,
  box,
  legibility,
});
const GOOD = JSON.stringify({
  kind: "document",
  lines: [
    line("PO No.: QB-1001", [100, 100, 500, 140]),
    line("Qty 2", [100, 200, 300, 240], "faint"),
    line("Total 10.00", [100, 300, 400, 340]),
  ],
});

interface Setup {
  readonly document?: DocumentRecord | null;
  readonly claim?: DocumentRecord | null;
  readonly stored?: StoredPage[];
  readonly picture?: PageImageResult | Error;
  readonly origin?: "synthetic" | "real";
  readonly harness?: Parameters<typeof harness>[0];
  readonly lockedRow?: DocumentRecord | null;
  readonly endVision?: boolean;
}

function setup(options: Setup = {}) {
  const h = harness({ limits: { maxOutputTokens: 8_192 }, ...options.harness });
  const order: string[] = [];
  const ends: RunEnd[] = [];
  const insertedPages: IndexedPage[] = [];
  const audits: { name: string; args: unknown[] }[] = [];
  const current = options.document === undefined ? record() : options.document;
  const claimed =
    options.claim === undefined
      ? current === null
        ? null
        : { ...current, visionStartedAt: NOW }
      : options.claim;
  const stored: StoredPage[] = [...(options.stored ?? [])];
  const repository = {
    findById: vi.fn(() => Promise.resolve(current)),
    claimVision: vi.fn(() => Promise.resolve(claimed)),
    pagesOf: vi.fn(() =>
      Promise.resolve([
        ...stored,
        ...insertedPages.map((page): StoredPage => ({
          ...page,
          readBy: "MODEL",
          readModel: "some-model",
          readPromptVersion: "read-page/1",
          linesLeftOut: 0,
        })),
      ]),
    ),
    lock: vi.fn(() =>
      Promise.resolve(
        options.lockedRow === undefined ? claimed : options.lockedRow,
      ),
    ),
    insertModelPage: vi.fn((_id: string, page: IndexedPage) => {
      insertedPages.push(page);
      order.push("page");
      return Promise.resolve();
    }),
    endVision: vi.fn(() => {
      order.push("end");
      return Promise.resolve(options.endVision ?? true);
    }),
    endRun: vi.fn((_id: string, _run: number, end: RunEnd) => {
      ends.push(end);
      return Promise.resolve(true);
    }),
  };
  const note = (name: string) =>
    vi.fn((...args: unknown[]) => {
      audits.push({ name, args });
      order.push(name);
      return Promise.resolve();
    });
  const auditor = {
    pageReadByModel: note("page-read-by-model"),
    readByModel: note("read-by-model"),
    aiBlocked: note("ai-blocked"),
    readFailed: note("read-failed"),
    notRead: note("not-read"),
    refused: note("refused"),
  };
  const drawn = () =>
    options.picture instanceof Error
      ? Promise.reject(options.picture)
      : Promise.resolve(options.picture ?? PICTURE);
  const pictures = {
    read: vi.fn(drawn),
    readPdfPage:
      vi.fn<(bytes: Uint8Array, pageNo: number) => ReturnType<typeof drawn>>(
        drawn,
      ),
  };
  const queue = {
    enqueueFields: vi.fn(() => {
      order.push("queued");
      return Promise.resolve(true);
    }),
  };
  const text = { deleteObject: vi.fn(() => Promise.resolve(true)) };
  const store = { read: vi.fn(() => Promise.resolve(new Uint8Array([9, 9]))) };
  const service = new DocumentVisionService(
    repository as unknown as DocumentRepository,
    store as unknown as DocumentStore,
    auditor as unknown as DocumentAuditor,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- an abstract DI token used as an interface: a cast to it is stripped by no-unnecessary-type-assertion
    { now: () => NOW },
    {
      transaction: (work: () => Promise<unknown>) => {
        order.push("begin");
        return work().then((value) => {
          order.push("commit");
          return value;
        });
      },
    } as unknown as Database,
    h.gateway,
    {
      dataOrigin: options.origin ?? "synthetic",
      documents: { vision: { budgetMs: 600_000 } },
    } as unknown as AppConfig,
    pictures as unknown as PageImageProcess,
    queue as unknown as DocumentQueue,
    text as unknown as DocumentTextService,
  );
  return {
    service,
    h,
    repository,
    auditor,
    pictures,
    queue,
    text,
    ends,
    audits,
    order,
    insertedPages,
  };
}

describe("DocumentVisionService.run", () => {
  it("reads the picture, stores the page with its audit row in one transaction, then moves on and queues the fields job after the commit", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "trace-v")).toBe("read");
    expect(t.order).toEqual([
      "begin",
      "page",
      "page-read-by-model",
      "commit",
      "begin",
      "end",
      "read-by-model",
      "commit",
      "queued",
    ]);
    const page = t.insertedPages[0];
    expect(page?.segments.map((s) => s.text)).toEqual([
      "PO No.: QB-1001",
      "Qty 2",
      "Total 10.00",
    ]);
    expect(page?.segments.every((s) => s.flags[0]?.flag === "model_read")).toBe(
      true,
    );
    const facts = t.audits[0]?.args[2] as Record<string, unknown>;
    expect(facts).toMatchObject({
      page: 1,
      clear: 2,
      faint: 1,
      unsure: 0,
      leftOut: 0,
      promptVersion: "read-page/1",
    });
    // Flat scalars: no line, no image and no answer in the row.
    expect(JSON.stringify(t.audits)).not.toContain("QB-1001");
  });

  it("sends the picture alone: no tools, no file name, the low effort, and the destination labels the server decides", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    const t = setup({ harness: { provider } });
    await t.service.run(ID, 1, "trace-v");
    const request = provider.requests[0];
    expect(request?.tools).toEqual([]);
    expect(request?.effort).toBe("low");
    expect(request?.feature).toBe(READ_PAGE_FEATURE);
    expect(request?.promptVersion).toBe("read-page/1");
    expect(request?.instructions).toContain("1000 pixels wide");
    expect(request?.instructions).toContain("1400 pixels tall");
    const parts: readonly { type: string }[] =
      request?.messages.flatMap((m) => [...m.parts]) ?? [];
    expect(parts.filter((p) => p.type === "image")).toHaveLength(1);
    expect(JSON.stringify(request)).not.toContain("a-private-name");
    expect(t.h.rows[0]?.context).toMatchObject({
      feature: "document-vision",
      classification: "confidential",
      origin: "synthetic",
      actor: null,
      documentId: ID,
    });
    expect(t.h.rows[0]?.images).toBe(true);
  });

  it("calls the model once for a job delivered twice, and never for a stale run", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("read");
    t.repository.claimVision.mockResolvedValueOnce(null);
    expect(await t.service.run(ID, 1, "t")).toBe("skipped");
    expect(provider.requests).toHaveLength(1);

    const stale = setup({ harness: { provider: new ScriptedProvider([]) } });
    expect(await stale.service.run(ID, 2, "t")).toBe("skipped");
    const moved = setup({ document: record({ status: "EXTRACTING" }) });
    expect(await moved.service.run(ID, 1, "t")).toBe("skipped");
    const unqueued = setup({ document: record({ visionQueuedAt: null }) });
    expect(await unqueued.service.run(ID, 1, "t")).toBe("skipped");
    for (const x of [stale, moved, unqueued]) {
      expect(x.repository.claimVision).not.toHaveBeenCalled();
      expect(x.h.rows).toHaveLength(0);
    }
  });

  it.each(["FAILED", "DELETED"] as const)(
    "writes nothing when the row moved on to %s while the model answered",
    async (status) => {
      const provider = new ScriptedProvider([answer(GOOD)]);
      const t = setup({
        harness: { provider },
        // Claimed, as a row of this run would be: only the status says it moved on.
        lockedRow: record({ status, visionStartedAt: NOW }),
      });
      expect(await t.service.run(ID, 1, "t")).toBe("skipped");
      expect(t.insertedPages).toEqual([]);
      expect(t.audits).toEqual([]);
      expect(t.queue.enqueueFields).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["the deployment says real", "real", true],
    ["the file was not stated synthetic", "synthetic", false],
  ] as const)(
    "refuses, with ai_not_allowed and no model call, when %s",
    async (_why, origin, attested) => {
      const provider = new ScriptedProvider([answer(GOOD)]);
      const t = setup({
        origin,
        document: record({ attested }),
        harness: {
          provider,
          decision: { allowed: false, rule: "real-data", reason: "no" },
        },
      });
      expect(await t.service.run(ID, 1, "trace-b")).toBe("blocked");
      expect(provider.requests).toHaveLength(0);
      expect(t.ends).toEqual([
        {
          status: "BLOCKED_BY_POLICY",
          reasonCode: "ai_not_allowed",
          traceId: "trace-b",
          now: NOW,
        },
      ]);
      expect(t.audits.map((a) => a.name)).toEqual(["ai-blocked"]);
      expect(t.h.destinationRefusals[0]?.context.origin).toBe("real");
      expect(t.insertedPages).toEqual([]);
    },
  );

  it("takes the origin from the stored row and the deployment, whatever any request said", async () => {
    // The service has no request in its signature: the origin is computed from
    // the row and DATA_ORIGIN, so there is nothing a header, query or body could set.
    const provider = new ScriptedProvider([answer(GOOD)]);
    const t = setup({ harness: { provider } });
    await t.service.run(ID, 1, "t");
    expect(t.h.decisions[0]).toMatchObject({ origin: "synthetic" });
    expect(t.service.run.length).toBe(3);
  });

  it("asks once more when the answer breaks the limits, and ends ai_bad_answer when the second does too", async () => {
    const tooMany = JSON.stringify({ kind: "document", lines: [] });
    const provider = new ScriptedProvider([answer(tooMany), answer(tooMany)]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(provider.requests).toHaveLength(2);
    expect(t.ends[0]).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_bad_answer",
    });
    expect(t.insertedPages).toEqual([]);
  });

  it("keeps the second answer when the first was refused and the second is fine", async () => {
    const provider = new ScriptedProvider([
      answer(JSON.stringify({ kind: "document", lines: [] })),
      answer(GOOD),
    ]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("read");
    expect(provider.requests).toHaveLength(2);
  });

  it("ends ai_bad_answer for an answer that is not in the shape, after the gateway's own asking again", async () => {
    const provider = new ScriptedProvider([answer("not json at all")]);
    const t = setup({ harness: { provider, limits: { maxAttempts: 2 } } });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends[0]?.reasonCode).toBe("ai_bad_answer");
  });

  it.each([
    ["a provider that times out", AiProviderError.timeout(), "ai_timed_out"],
    [
      "a provider that is down",
      AiProviderError.fromHttpStatus(503),
      "ai_unavailable",
    ],
  ] as const)(
    "ends FAILED with %s as %s, and stores nothing for the picture it did not read",
    async (_why, error, code) => {
      const provider = new ScriptedProvider([error]);
      const t = setup({ harness: { provider, limits: { maxAttempts: 1 } } });
      expect(await t.service.run(ID, 1, "t")).toBe("failed");
      expect(t.ends[0]).toMatchObject({ status: "FAILED", reasonCode: code });
      expect(t.insertedPages).toEqual([]);
    },
  );

  it("reads only the pages not yet stored, so a retry pays for the missing one", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    const storedPage: StoredPage = {
      pageNo: 1,
      widthPt: 1000,
      heightPt: 1400,
      rotation: 0,
      characters: 5,
      readBy: "MODEL",
      readModel: "some-model",
      readPromptVersion: "read-page/1",
      linesLeftOut: 0,
      segments: [
        {
          id: "s1",
          row: 0,
          text: "Done",
          box: [0, 0, 0.1, 0.1],
          fontSize: 0.01,
          flags: [{ flag: "model_read", legibility: "clear" }],
        },
      ],
    };
    const t = setup({
      harness: { provider },
      document: record({ visionPages: 2 }),
      stored: [storedPage],
    });
    expect(await t.service.run(ID, 1, "t")).toBe("read");
    expect(provider.requests).toHaveLength(1);
    expect(t.pictures.read).toHaveBeenCalledTimes(1);
    expect(t.insertedPages).toHaveLength(1);
    expect(t.insertedPages[0]?.pageNo).toBe(2);
    // Ids run on from the page already stored.
    expect(t.insertedPages[0]?.segments[0]?.id).toBe("s2");
  });

  it("ends UNSUPPORTED nothing_legible for a picture that is not text, and no_text_layer for a blank one", async () => {
    const photo = setup({
      harness: {
        provider: new ScriptedProvider([
          answer(JSON.stringify({ kind: "photo_without_text", lines: [] })),
        ]),
      },
    });
    expect(await photo.service.run(ID, 1, "t")).toBe("unsupported");
    expect(photo.ends[0]).toMatchObject({
      status: "UNSUPPORTED",
      reasonCode: "nothing_legible",
    });
    const blank = setup({
      harness: {
        provider: new ScriptedProvider([
          answer(JSON.stringify({ kind: "blank", lines: [] })),
        ]),
      },
    });
    expect(await blank.service.run(ID, 1, "t")).toBe("unsupported");
    expect(blank.ends[0]?.reasonCode).toBe("no_text_layer");
  });

  it("ends UNSUPPORTED nothing_legible when more than half the lines are unsure", async () => {
    const unsure = JSON.stringify({
      kind: "document",
      lines: [
        line("one", [100, 100, 300, 130], "unsure"),
        line("two", [100, 200, 300, 230], "unsure"),
        line("three", [100, 300, 300, 330], "clear"),
      ],
    });
    const t = setup({
      harness: { provider: new ScriptedProvider([answer(unsure)]) },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("unsupported");
    expect(t.ends[0]?.reasonCode).toBe("nothing_legible");
  });

  it("refuses a picture the child will not take, deletes the stored copy, and calls no model", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    const t = setup({
      harness: { provider },
      picture: { kind: "refused", code: "image_too_large", findings: [] },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("refused");
    expect(provider.requests).toHaveLength(0);
    expect(t.ends[0]).toMatchObject({
      status: "REFUSED",
      reasonCode: "image_too_large",
    });
    expect(t.text.deleteObject).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["timed_out", 0, "FAILED", "timed_out"],
    ["crashed", 0, "FAILED", "crashed"],
    ["bad_output", 0, "FAILED", "bad_output"],
    ["crashed", 1, "REFUSED", "unreadable"],
    ["bad_output", 1, "REFUSED", "unreadable"],
    ["timed_out", 1, "FAILED", "timed_out"],
  ] as const)(
    "turns a child that ended with %s on retry %s into %s %s",
    async (failure, retryCount, status, reason) => {
      const provider = new ScriptedProvider([answer(GOOD)]);
      const t = setup({
        harness: { provider },
        document: record({ retryCount }),
        picture: new ReaderFailedError(failure, "x"),
      });
      await t.service.run(ID, 1, "t");
      expect(t.ends[0]).toMatchObject({ status, reasonCode: reason });
      expect(provider.requests).toHaveLength(0);
      expect(t.text.deleteObject).toHaveBeenCalledTimes(
        status === "REFUSED" ? 1 : 0,
      );
    },
  );

  it("ends a run that has used its budget as ai_timed_out, and keeps the pages it stored", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    let now = NOW.getTime();
    const t = setup({
      harness: { provider },
      document: record({ visionPages: 2 }),
    });
    // The clock jumps past the budget after the first page.
    (t.service as unknown as { clock: { now: () => Date } }).clock = {
      now: () => {
        now += 400_000;
        return new Date(now);
      },
    };
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends[0]).toMatchObject({ reasonCode: "ai_timed_out" });
    expect(t.insertedPages).toHaveLength(1);
  });

  it("stays out of a document that is neither a picture nor a PDF: it ends as it always did", async () => {
    const t = setup({
      document: record({ objectKey: "documents/2026/12/x.xlsx" }),
    });
    expect(await t.service.run(ID, 1, "t")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({
      status: "UNSUPPORTED",
      reasonCode: "needs_vision",
    });
    expect(t.pictures.read).not.toHaveBeenCalled();
    expect(t.pictures.readPdfPage).not.toHaveBeenCalled();
  });
});

// A scanned PDF (ADR 0085): the pages with a text layer were stored before the
// run was queued, and the run reads the others.
describe("DocumentVisionService.run on a scanned PDF", () => {
  const PDF_KEY = { objectKey: "documents/2026/12/x.pdf" };
  const textPage = (pageNo: number, firstId: number): StoredPage => ({
    pageNo,
    widthPt: 595,
    heightPt: 842,
    rotation: 0,
    characters: 20,
    readBy: "TEXT_LAYER",
    readModel: null,
    readPromptVersion: null,
    linesLeftOut: 0,
    segments: [0, 1].map((n) => ({
      id: `s${String(firstId + n)}`,
      row: n,
      text: "A line of the text layer",
      box: [0.1, 0.1 + n * 0.1, 0.5, 0.05],
      fontSize: 0.02,
      flags: [],
    })),
  });
  const modelPage = (pageNo: number): StoredPage => ({
    ...textPage(pageNo, 90),
    readBy: "MODEL",
    readModel: "some-model",
    readPromptVersion: "read-page/1",
    segments: [
      {
        id: "s5",
        row: 0,
        text: "Read earlier",
        box: [0.1, 0.1, 0.5, 0.05],
        fontSize: 0.02,
        flags: [{ flag: "model_read", legibility: "clear" }],
      },
    ],
  });

  it("draws and reads each scan page of a mixed PDF, in order, and numbers its lines after the text pages", async () => {
    const provider = new ScriptedProvider([answer(GOOD), answer(GOOD)]);
    const t = setup({
      harness: { provider },
      document: record({ ...PDF_KEY, visionPages: 2 }),
      stored: [textPage(1, 1), textPage(3, 3)],
    });
    expect(await t.service.run(ID, 1, "t")).toBe("read");
    expect(t.pictures.read).not.toHaveBeenCalled();
    expect(t.pictures.readPdfPage.mock.calls.map((call) => call[1])).toEqual([
      2, 4,
    ]);
    expect(provider.requests).toHaveLength(2);
    expect(t.insertedPages.map((page) => page.pageNo)).toEqual([2, 4]);
    // The text pages hold s1 to s4: the first line read is s5, and the next page goes on.
    expect(t.insertedPages[0]?.segments.map((s) => s.id)).toEqual([
      "s5",
      "s6",
      "s7",
    ]);
    expect(t.insertedPages[1]?.segments[0]?.id).toBe("s8");
    // The text pages are not read by a model, and cost nothing.
    expect(t.h.rows).toHaveLength(2);
    expect(t.queue.enqueueFields).toHaveBeenCalledTimes(1);
  });

  it("on a retry reads only the scan page that is not stored yet: one call, one page", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    const t = setup({
      harness: { provider },
      document: record({ ...PDF_KEY, visionPages: 2 }),
      stored: [textPage(1, 1), modelPage(2), textPage(3, 6)],
    });
    expect(await t.service.run(ID, 1, "t")).toBe("read");
    expect(t.pictures.readPdfPage.mock.calls.map((call) => call[1])).toEqual([
      4,
    ]);
    expect(provider.requests).toHaveLength(1);
    // Ids continue after the highest stored, not after the number of lines.
    expect(t.insertedPages[0]?.segments[0]?.id).toBe("s8");
  });

  it("refuses a PDF whose page the child will not draw, with its findings in the audit row, and deletes the copy", async () => {
    const provider = new ScriptedProvider([answer(GOOD)]);
    const t = setup({
      harness: { provider },
      document: record({ ...PDF_KEY, visionPages: 1 }),
      picture: {
        kind: "refused",
        code: "active_content",
        findings: ["javascript"],
      },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("refused");
    expect(provider.requests).toHaveLength(0);
    expect(t.ends[0]).toMatchObject({
      status: "REFUSED",
      reasonCode: "active_content",
    });
    expect(t.audits.find((a) => a.name === "refused")?.args[2]).toEqual([
      "javascript",
    ]);
    expect(t.text.deleteObject).toHaveBeenCalled();
  });

  it("does not end a mixed PDF as nothing_legible because its scan lines are unsure: its text stands", async () => {
    const unsure = JSON.stringify({
      kind: "document",
      lines: [
        line("???", [100, 100, 300, 140], "unsure"),
        line("?!?", [100, 200, 300, 240], "unsure"),
        line("???", [100, 300, 300, 340], "unsure"),
      ],
    });
    // Three of the five lines are unsure: more than half, as a whole.
    const mixed = setup({
      harness: { provider: new ScriptedProvider([answer(unsure)]) },
      document: record({ ...PDF_KEY, visionPages: 1 }),
      stored: [textPage(1, 1)],
    });
    expect(await mixed.service.run(ID, 1, "t")).toBe("read");
    // The same answer for a document read by the model alone ends it.
    const alone = setup({
      harness: { provider: new ScriptedProvider([answer(unsure)]) },
      document: record({ ...PDF_KEY, visionPages: 1 }),
    });
    expect(await alone.service.run(ID, 1, "t")).toBe("unsupported");
    expect(alone.ends[0]).toMatchObject({ reasonCode: "nothing_legible" });
  });
});
