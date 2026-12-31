import {
  documentPagesResponseSchema,
  documentViewResponseSchema,
  type DocumentStatus,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentQueue } from "../../src/modules/documents/document-queue.js";
import { DocumentSweepService } from "../../src/modules/documents/document-sweep.service.js";
import { DocumentTextService } from "../../src/modules/documents/document-text.service.js";
import {
  PdfReaderProcess,
  ReaderFailedError,
} from "../../src/modules/documents/reader/pdf-reader-process.js";
import { ENQUEUE_LIMIT_MS } from "../../src/queue/enqueue.js";
import { QueueService } from "../../src/queue/queue.service.js";
import { ObjectStorage } from "../../src/storage/object-storage.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import {
  documentRows,
  getDocument,
  listObjectKeys,
  postDocument,
  prismaOf,
} from "../support/documents.js";
import { activePdf, nulLetterPdf, plainPdf } from "../support/pdf-fixtures.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const demoPdf = (name: string): Buffer =>
  readFileSync(
    resolve(import.meta.dirname, "../../../web/public/demo-documents", name),
  );

/** Reading on, and an upload limit these files cannot reach. */
const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};

const view = (body: unknown) => documentViewResponseSchema.parse(body).data;

/** Waits until the document reaches one of the statuses, and returns its view. */
async function waitFor(
  t: TestApp,
  browser: Browser,
  id: string,
  statuses: DocumentStatus[],
) {
  return vi.waitFor(
    async () => {
      const res = await getDocument(t, browser, id);
      expect(res.status).toBe(200);
      const current = view(res.body);
      expect(statuses).toContain(current.status);
      return current;
    },
    { timeout: 25_000, interval: 150 },
  );
}

/**
 * Waits for a refused document's stored copy to be gone. The refusal commits
 * first and the copy is deleted just after it, outside that transaction, so a
 * view taken between the two says REFUSED with the deletion still to come.
 */
async function waitForObjectDeleted(t: TestApp, browser: Browser, id: string) {
  return vi.waitFor(
    async () => {
      const current = view((await getDocument(t, browser, id)).body);
      expect(current.status).toBe("REFUSED");
      expect(current.objectDeleted).toBe(true);
      return current;
    },
    { timeout: 25_000, interval: 150 },
  );
}

/** Uploads a file that its uploader states is synthetic demo data. */
async function uploadAttested(t: TestApp, browser: Browser, bytes: Uint8Array) {
  const res = await postDocument(t, browser, Buffer.from(bytes), {
    attested: true,
  });
  expect(res.status).toBe(202);
  return (res.body as { data: { id: string } }).data.id;
}

const rowsOf = async (t: TestApp, action: string) =>
  (await auditEvents(t)).filter((e) => e.action === action);

describe("reading a stored document, through the queue", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("takes an upload through to NEEDS_REVIEW, with its pages stored, its counts shown and an audit row that holds no text", async () => {
    const id = await uploadAttested(t, support, await plainPdf());
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.counts).toMatchObject({ pages: 1, segments: 2, hidden: 0 });
    expect(done.counts?.characters).toBeGreaterThan(30);
    expect(done.reasonCode).toBeNull();
    expect(done.canRetry).toBe(false);
    expect(done.steps.map((s) => [s.key, s.state])).toEqual([
      ["stored", "done"],
      ["read", "done"],
      ["type", "done"],
      ["fields", "done"],
    ]);
    expect(done.steps[1]?.startedAt).not.toBeNull();
    expect(done.steps[1]?.finishedAt).not.toBeNull();
    // The type has the time it was stored, and no start: where the call began inside the run is not kept.
    expect(done.steps[2]?.startedAt).toBeNull();
    expect(done.steps[2]?.finishedAt).not.toBeNull();
    expect(done.steps[3]?.startedAt).not.toBeNull();
    expect(done.steps[3]?.finishedAt).not.toBeNull();

    const pages = await prismaOf(t).documentPage.findMany({
      where: { documentId: id },
    });
    expect(pages).toHaveLength(1);

    const [row] = await rowsOf(t, "document.read");
    expect(row?.actor).toEqual({ kind: "system", name: "document-reader" });
    expect(row?.changes).toMatchObject({
      documentId: id,
      pages: 1,
      segments: 2,
      hidden: 0,
    });
    expect(JSON.stringify(row)).not.toContain("Purchase order");
  });

  it("reads and stores a file whose font calls a letter the NUL character, which PostgreSQL would refuse", async () => {
    const id = await uploadAttested(
      t,
      support,
      await nulLetterPdf(
        "BT /F1 12 Tf 50 780 Td (Order PO-45A0123 of ten pieces) Tj ET",
      ),
    );
    await waitFor(t, support, id, ["NEEDS_REVIEW", "FAILED"]);
    const [page] = await prismaOf(t).documentPage.findMany({
      where: { documentId: id },
    });
    expect(page?.segments).toMatchObject([
      { text: "Order PO-45\ufffd0123 of ten pieces" },
    ]);
  });

  it("gives the pages route each page's size and each segment's id, box and flags, and not one word", async () => {
    const id = await uploadAttested(
      t,
      support,
      new Uint8Array(demoPdf("po-letter-so-0119.pdf")),
    );
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const res = await call(t, support, "get", `${API}/documents/${id}/pages`);
    expect(res.status).toBe(200);
    const { data } = documentPagesResponseSchema.parse(res.body);
    expect(data.pages).toHaveLength(1);
    expect(data.pages[0]).toMatchObject({ pageNo: 1, rotation: 0 });
    expect(data.pages[0]?.widthPt).toBeCloseTo(595.28, 1);
    const segments = data.pages[0]?.segments ?? [];
    expect(segments.length).toBeGreaterThan(20);
    expect(segments[0]?.id).toBe("s1");
    for (const segment of segments) {
      expect(Object.keys(segment).sort()).toEqual([
        "box",
        "flags",
        "fontSize",
        "id",
        "row",
      ]);
    }
    expect(JSON.stringify(res.body)).not.toContain("Purchase order");
    expect(JSON.stringify(res.body)).not.toContain("PO-LK-4926");
  });

  it("ends a refused file with its stored object deleted, its row kept and an audit row written", async () => {
    const before = await listObjectKeys();
    const bytes = await activePdf("link-launch");
    const id = await uploadAttested(t, support, bytes);
    await waitFor(t, support, id, ["REFUSED"]);
    const refused = await waitForObjectDeleted(t, support, id);
    expect(refused.reasonCode).toBe("active_content");
    expect(refused.counts).toBeNull();
    expect(refused.steps[1]?.state).toBe("stopped");

    const [row] = (await documentRows(t)).filter((r) => r.id === id);
    expect(row?.status).toBe("REFUSED");
    expect(row?.objectDeletedAt).not.toBeNull();
    // The row is kept, the bytes are not.
    const after = await listObjectKeys();
    expect(after.filter((k) => k === row?.objectKey)).toEqual([]);
    expect(after.length).toBe(before.length);

    const [audit] = (await rowsOf(t, "document.refused")).filter(
      (e) => e.entityId === id,
    );
    expect(audit?.changes).toMatchObject({
      reasonCode: "active_content",
      findings: "launch",
    });
    // The view carries the trace id of the run, which finds its audit row.
    expect(refused.traceId).toBeTruthy();
    expect(audit?.traceId).toBe(refused.traceId);
    expect(
      (await rowsOf(t, "document.object-deleted")).some(
        (e) => e.entityId === id,
      ),
    ).toBe(true);
  });

  it("stores a scan and does not read it: UNSUPPORTED no_text_layer, the object kept", async () => {
    const id = await uploadAttested(
      t,
      support,
      new Uint8Array(demoPdf("po-letter-so-0120-scanned.pdf")),
    );
    const scan = await waitFor(t, support, id, ["UNSUPPORTED"]);
    expect(scan.reasonCode).toBe("no_text_layer");
    expect(scan.counts).toBeNull();
    const [row] = (await documentRows(t)).filter((r) => r.id === id);
    expect(await listObjectKeys()).toContain(row?.objectKey);
    expect(
      await prismaOf(t).documentPage.count({ where: { documentId: id } }),
    ).toBe(0);
  });

  it("returns the same document, with duplicate true, when a file is sent again at NEEDS_REVIEW", async () => {
    const bytes = Buffer.from(await plainPdf());
    const first = await postDocument(t, support, bytes, { attested: true });
    const id = (first.body as { data: { id: string } }).data.id;
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const before = (await documentRows(t)).length;
    const again = await postDocument(t, support, bytes, { attested: true });
    // Nothing was stored, so 200 and not 202.
    expect(again.status).toBe(200);
    const data = (
      again.body as {
        data: { id: string; duplicate: boolean; status: DocumentStatus };
      }
    ).data;
    expect(data.duplicate).toBe(true);
    expect(data.id).toBe(id);
    expect(data.status).toBe("NEEDS_REVIEW");
    expect((await documentRows(t)).length).toBe(before);
  });

  it("starts a new visitor of the demo with nothing: the same file, sent from another sign-in, is a new document", async () => {
    const bytes = Buffer.from(await plainPdf());
    const first = await postDocument(t, support, bytes, { attested: true });
    const id = (first.body as { data: { id: string } }).data.id;
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const other = await demoSignIn(t, "SUPPORT");
    const theirs = await postDocument(t, other, bytes, { attested: true });
    expect(theirs.status).toBe(202);
    const data = (theirs.body as { data: { id: string; duplicate: boolean } })
      .data;
    expect(data.duplicate).toBe(false);
    expect(data.id).not.toBe(id);
  });

  it("answers 409 for the pages of a document that was not read, and 404 for another visitor", async () => {
    const id = await uploadAttested(t, support, await activePdf("xfa"));
    await waitFor(t, support, id, ["REFUSED"]);
    const early = await call(t, support, "get", `${API}/documents/${id}/pages`);
    expect(early.status).toBe(409);

    const read = await uploadAttested(t, support, await plainPdf());
    await waitFor(t, support, read, ["NEEDS_REVIEW"]);
    const other = await demoSignIn(t, "SUPPORT");
    expect(
      (await call(t, other, "get", `${API}/documents/${read}/pages`)).status,
    ).toBe(404);
  });
});

describe("a file nobody stated to be synthetic", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("is stored and never opened: UNSUPPORTED not_attested, no read of the object and no reader process", async () => {
    const get = vi.spyOn(t.app.get(ObjectStorage), "get");
    const read = vi.spyOn(t.app.get(PdfReaderProcess), "read");
    const res = await postDocument(t, support, Buffer.from(await plainPdf()));
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    const done = await waitFor(t, support, id, ["UNSUPPORTED"]);
    expect(done.reasonCode).toBe("not_attested");
    expect(done.attested).toBe(false);
    expect(get).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    const [row] = await documentRows(t);
    expect(await listObjectKeys()).toContain(row?.objectKey);
    const notRead = await rowsOf(t, "document.not-read");
    expect(notRead.map((e) => e.changes)).toEqual([
      expect.objectContaining({ documentId: id, reasonCode: "not_attested" }),
    ]);
  });

  it("makes a new document when the same file is sent again after it ended UNSUPPORTED", async () => {
    const bytes = Buffer.from(await plainPdf());
    const first = await postDocument(t, support, bytes);
    const id = (first.body as { data: { id: string } }).data.id;
    await waitFor(t, support, id, ["UNSUPPORTED"]);
    const again = await postDocument(t, support, bytes);
    expect(again.status).toBe(202);
    const data = (again.body as { data: { id: string; duplicate: boolean } })
      .data;
    expect(data.duplicate).toBe(false);
    expect(data.id).not.toBe(id);
  });
});

/** A reader that fails for as many reads as it is told to, then reads for real. */
function flakyReader(
  failures: number,
  code: "crashed" | "timed_out" | "bad_output" = "crashed",
) {
  const real = { calls: 0 };
  const fake = {
    calls: real,
    read: vi.fn(async (bytes: Uint8Array) => {
      real.calls += 1;
      if (real.calls <= failures) throw new ReaderFailedError(code, "test");
      return new PdfReaderProcess({
        maxPages: 20,
        maxChars: 200_000,
        maxItemsPerPage: 5_000,
        maxStreamBytes: 64 * 1_048_576,
        maxUnpackedBytes: 256 * 1_048_576,
        maxImagePixels: 24_000_000,
        timeoutMs: 20_000,
        heapMb: 256,
      }).read(bytes);
    }),
  };
  return fake;
}

describe("a failed read, and reading it again", () => {
  let t: TestApp;
  let support: Browser;
  let reader: ReturnType<typeof flakyReader>;

  beforeAll(async () => {
    await resetTestData();
    reader = flakyReader(1);
    t = await createTestApp(READING, [], (builder) =>
      builder.overrideProvider(PdfReaderProcess).useValue(reader),
    );
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("ends FAILED with its reason, and a retry runs the job again as a new run", async () => {
    const id = await uploadAttested(t, support, await plainPdf());
    const failed = await waitFor(t, support, id, ["FAILED"]);
    expect(failed.reasonCode).toBe("crashed");
    expect(failed.canRetry).toBe(true);
    expect(failed.steps[1]?.state).toBe("stopped");
    expect((await rowsOf(t, "document.read-failed")).length).toBe(1);
    const [failure] = await rowsOf(t, "document.read-failed");
    expect(failed.traceId).toBeTruthy();
    expect(failure?.traceId).toBe(failed.traceId);

    const retry = await call(
      t,
      support,
      "post",
      `${API}/documents/${id}/retry`,
      {
        csrf: true,
      },
    );
    expect(retry.status).toBe(202);
    // Its pages were never stored, so the read starts again from UPLOADED.
    expect(view(retry.body).status).toBe("UPLOADED");
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.counts?.pages).toBe(1);
    expect(reader.calls.calls).toBe(2);

    const [row] = (await documentRows(t)).filter((r) => r.id === id);
    expect(row).toMatchObject({
      runNo: 2,
      retryCount: 1,
      reasonCode: null,
    });
    // The new run is not tied to the old run's trace id.
    expect(done.traceId).not.toBe(failed.traceId);
    const retried = (await rowsOf(t, "document.retried")).filter(
      (e) => e.entityId === id,
    );
    expect(retried).toHaveLength(1);
    expect(retried[0]?.changes).toMatchObject({
      runNo: 2,
      retryCount: 1,
      phase: "read",
    });
  });

  it("refuses a retry of a document that did not fail, and one from another visitor", async () => {
    const id = await uploadAttested(t, support, await activePdf("xfa"));
    await waitFor(t, support, id, ["REFUSED"]);
    const notFailed = await call(
      t,
      support,
      "post",
      `${API}/documents/${id}/retry`,
      { csrf: true },
    );
    expect(notFailed.status).toBe(409);

    const other = await demoSignIn(t, "SUPPORT");
    const theirs = await call(
      t,
      other,
      "post",
      `${API}/documents/${id}/retry`,
      {
        csrf: true,
      },
    );
    expect(theirs.status).toBe(404);
  });

  it("needs a signed-in person with documents.upload and the CSRF header", async () => {
    const id = await uploadAttested(t, support, await activePdf("xfa"));
    await waitFor(t, support, id, ["REFUSED"]);
    expect(
      (await call(t, null, "post", `${API}/documents/${id}/retry`)).status,
    ).toBe(401);
    expect(
      (await call(t, support, "post", `${API}/documents/${id}/retry`)).status,
    ).toBe(403);
    const warehouse = await demoSignIn(t, "WAREHOUSE");
    expect(
      (
        await call(t, warehouse, "post", `${API}/documents/${id}/retry`, {
          csrf: true,
        })
      ).status,
    ).toBe(403);
  });
});

describe("a document that keeps failing", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING, [], (builder) =>
      builder
        .overrideProvider(PdfReaderProcess)
        .useValue(flakyReader(99, "timed_out")),
    );
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("can be read again three times and no more", async () => {
    const id = await uploadAttested(t, support, await plainPdf());
    await waitFor(t, support, id, ["FAILED"]);
    for (let n = 1; n <= 3; n += 1) {
      const retry = await call(
        t,
        support,
        "post",
        `${API}/documents/${id}/retry`,
        {
          csrf: true,
        },
      );
      expect(retry.status, `retry ${String(n)}`).toBe(202);
      await vi.waitFor(
        async () => {
          const current = view((await getDocument(t, support, id)).body);
          expect(current.status).toBe("FAILED");
          expect((await documentRows(t))[0]?.retryCount).toBe(n);
        },
        { timeout: 20_000, interval: 150 },
      );
    }
    const current = view((await getDocument(t, support, id)).body);
    expect(current.canRetry).toBe(false);
    const fourth = await call(
      t,
      support,
      "post",
      `${API}/documents/${id}/retry`,
      {
        csrf: true,
      },
    );
    expect(fourth.status).toBe(409);
  });

  it("makes a new document when the same file is sent again after it ended FAILED", async () => {
    const bytes = Buffer.from(await plainPdf());
    const first = await postDocument(t, support, bytes, { attested: true });
    const id = (first.body as { data: { id: string } }).data.id;
    await waitFor(t, support, id, ["FAILED"]);
    const again = await postDocument(t, support, bytes, { attested: true });
    expect(again.status).toBe(202);
    const data = (again.body as { data: { id: string; duplicate: boolean } })
      .data;
    expect(data.duplicate).toBe(false);
    expect(data.id).not.toBe(id);
  });
});

describe("a file that crashes the reader twice", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING, [], (builder) =>
      builder
        .overrideProvider(PdfReaderProcess)
        .useValue(flakyReader(99, "crashed")),
    );
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("is failed the first time, kept for the retry, and refused with its stored copy deleted the second time", async () => {
    const id = await uploadAttested(t, support, await plainPdf());
    const failed = await waitFor(t, support, id, ["FAILED"]);
    expect(failed.reasonCode).toBe("crashed");
    const [row] = (await documentRows(t)).filter((r) => r.id === id);
    expect(await listObjectKeys()).toContain(row?.objectKey);

    const retry = await call(
      t,
      support,
      "post",
      `${API}/documents/${id}/retry`,
      { csrf: true },
    );
    expect(retry.status).toBe(202);
    await waitFor(t, support, id, ["REFUSED"]);
    const refused = await waitForObjectDeleted(t, support, id);
    expect(refused.reasonCode).toBe("unreadable");
    expect(refused.canRetry).toBe(false);
    const [after] = (await documentRows(t)).filter((r) => r.id === id);
    expect(after?.objectDeletedAt).not.toBeNull();
    expect(await listObjectKeys()).not.toContain(row?.objectKey);
    const [audit] = (await rowsOf(t, "document.refused")).filter(
      (e) => e.entityId === id,
    );
    expect(audit?.changes).toMatchObject({
      reasonCode: "unreadable",
      findings: "crashed",
    });
  });
});

describe("a queue that never answers, as with Redis away", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING, [], (builder) =>
      builder
        .overrideProvider(PdfReaderProcess)
        .useValue(flakyReader(1, "timed_out")),
    );
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  /** A queue whose add waits for ever, as a command to a Redis that is away does. */
  const hang = () =>
    vi.spyOn(t.app.get(QueueService), "queue").mockReturnValue({
      add: () => new Promise(() => undefined),
    } as unknown as ReturnType<QueueService["queue"]>);
  const answersInTime = (started: number) => {
    expect(Date.now() - started).toBeLessThan(ENQUEUE_LIMIT_MS + 3_000);
  };

  it("still answers an upload and a retry within the limit, with the row stored and left to the sweep", async () => {
    const failedId = await uploadAttested(t, support, await plainPdf());
    await waitFor(t, support, failedId, ["FAILED"]);

    const hung = hang();
    try {
      const started = Date.now();
      const retry = await call(
        t,
        support,
        "post",
        `${API}/documents/${failedId}/retry`,
        { csrf: true },
      );
      answersInTime(started);
      expect(retry.status).toBe(202);
      expect(view(retry.body).status).toBe("UPLOADED");

      const uploadStarted = Date.now();
      const sent = await postDocument(
        t,
        support,
        Buffer.from(await activePdf("names-javascript")),
        { attested: true },
      );
      answersInTime(uploadStarted);
      expect(sent.status).toBe(202);
      const sentId = (sent.body as { data: { id: string } }).data.id;
      expect(view((await getDocument(t, support, sentId)).body).status).toBe(
        "UPLOADED",
      );
    } finally {
      hung.mockRestore();
    }
  }, 30_000);
});

describe("the sweep and a stale job", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("picks up a row whose job was never added, with a new run number so the job id is free", async () => {
    const lost = vi
      .spyOn(t.app.get(DocumentQueue), "enqueue")
      .mockResolvedValueOnce(false);
    const id = await uploadAttested(t, support, await plainPdf());
    lost.mockRestore();
    // Nothing reads it, and it is not yet old enough to be lost.
    const sweep = t.app.get(DocumentSweepService);
    expect(await sweep.sweep()).toMatchObject({ requeued: 0 });
    expect(view((await getDocument(t, support, id)).body).status).toBe(
      "UPLOADED",
    );

    await prismaOf(t).document.update({
      where: { id },
      data: { updatedAt: new Date(Date.now() - 3 * 60_000) },
    });
    expect(await sweep.sweep()).toMatchObject({ requeued: 1 });
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect((await documentRows(t)).find((r) => r.id === id)?.runNo).toBe(2);
  });

  it("fails a row stuck in READING for more than five minutes as timed_out, and its uploader may try again", async () => {
    const id = await uploadAttested(t, support, await plainPdf());
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    // The process that was reading it is gone: the row says READING since six minutes ago.
    await prismaOf(t).document.update({
      where: { id },
      data: {
        status: "READING",
        readStartedAt: new Date(Date.now() - 6 * 60_000),
        readFinishedAt: null,
      },
    });
    const report = await t.app.get(DocumentSweepService).sweep();
    expect(report.timedOut).toBe(1);
    expect(view((await getDocument(t, support, id)).body)).toMatchObject({
      status: "FAILED",
      reasonCode: "timed_out",
      canRetry: true,
    });
    expect(
      (await rowsOf(t, "document.read-failed")).some((e) => e.entityId === id),
    ).toBe(true);
  });

  it("does nothing for a job of an older run, or of a document that is no longer waiting", async () => {
    const id = await uploadAttested(
      t,
      support,
      await activePdf("page-additional-actions"),
    );
    await waitFor(t, support, id, ["REFUSED"]);
    const text = t.app.get(DocumentTextService);
    // The run the row is on, but it is finished.
    expect(await text.run(id, 1, "test-trace")).toBe("skipped");
    // A run number it was never on.
    expect(await text.run(id, 7, "test-trace")).toBe("skipped");
    expect(await text.run("0198f2c8-0000-7000-8000-000000000000", 1, "t")).toBe(
      "skipped",
    );
    expect(
      (await rowsOf(t, "document.refused")).filter((e) => e.entityId === id),
    ).toHaveLength(1);
  });

  it("deletes again, on the next sweep, the object of a refused document whose deletion failed", async () => {
    const storage = t.app.get(ObjectStorage);
    const failing = vi
      .spyOn(storage, "delete")
      .mockRejectedValueOnce(new Error("storage is down"));
    const id = await uploadAttested(
      t,
      support,
      await activePdf("open-action-launch"),
    );
    await waitFor(t, support, id, ["REFUSED"]);
    await vi.waitFor(() => {
      expect(failing).toHaveBeenCalled();
    });
    failing.mockRestore();
    const [row] = (await documentRows(t)).filter((r) => r.id === id);
    expect(row?.objectDeletedAt).toBeNull();
    expect(await listObjectKeys()).toContain(row?.objectKey);
    // While the copy exists the view must not say it is gone.
    expect(view((await getDocument(t, support, id)).body).objectDeleted).toBe(
      false,
    );

    const report = await t.app.get(DocumentSweepService).sweep();
    expect(report.objectsDeleted).toBe(1);
    const [after] = (await documentRows(t)).filter((r) => r.id === id);
    expect(after?.objectDeletedAt).not.toBeNull();
    expect(await listObjectKeys()).not.toContain(row?.objectKey);
    expect(view((await getDocument(t, support, id)).body).objectDeleted).toBe(
      true,
    );
  });
});
