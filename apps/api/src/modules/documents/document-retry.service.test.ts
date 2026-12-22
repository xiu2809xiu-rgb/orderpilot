import { describe, expect, it, vi } from "vitest";
import { ConflictError } from "../../common/domain-error.js";
import type { Database } from "../../database/database.js";
import type { DocumentAuditor } from "./document-auditor.js";
import type { DocumentQueue } from "./document-queue.js";
import { DocumentRetryService } from "./document-retry.service.js";
import type { DocumentActor, DocumentRecord } from "./document-types.js";
import {
  DocumentAlreadyStoredError,
  type DocumentRepository,
} from "./document.repository.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const USER = "0198a3c2-4b1e-7c4a-9f10-000000000001";
const NOW = new Date("2026-12-14T08:00:00.000Z");
const COUNTS = { pages: 1, segments: 2, characters: 30, hidden: 0 };
const REQUEST = { ip: null, traceId: "trace-retry" };
const ACTOR: DocumentActor = {
  userId: USER,
  role: "SUPPORT",
  displayName: "Sam Support",
  demo: false,
  sessionId: "s1",
};

const failed = (over: Partial<DocumentRecord> = {}): DocumentRecord =>
  ({
    id: ID,
    dedupeScope: `user:${USER}`,
    fileName: "x.pdf",
    byteSize: 1000,
    sha256: "a".repeat(64),
    attested: true,
    reasonCode: null,
    traceId: null,
    objectDeletedAt: null,
    status: "FAILED",
    retryCount: 0,
    runNo: 1,
    counts: null,
    createdAt: NOW,
    readStartedAt: null,
    readFinishedAt: null,
    fieldsStartedAt: null,
    fieldsFinishedAt: null,
    version: 1,
    classification: null,
    extracted: false,
    ...over,
  }) as DocumentRecord;

function setup(document: DocumentRecord) {
  const next = { ...document, status: "EXTRACTING", runNo: document.runNo + 1 };
  const repository = {
    findById: vi.fn(() => Promise.resolve(document)),
    restart: vi.fn(() => Promise.resolve(next as DocumentRecord)),
    restartFields: vi.fn(() => Promise.resolve(next as DocumentRecord)),
  };
  const queue = {
    enqueue: vi.fn(() => Promise.resolve(true)),
    enqueueFields: vi.fn(() => Promise.resolve(true)),
  };
  const auditor = { retried: vi.fn(() => Promise.resolve()) };
  const service = new DocumentRetryService(
    repository as unknown as DocumentRepository,
    auditor as unknown as DocumentAuditor,
    queue as unknown as DocumentQueue,
    {
      transaction: (work: () => Promise<unknown>) => work(),
    } as unknown as Database,
  );
  return { service, repository, queue, auditor };
}

describe("DocumentRetryService.retry", () => {
  it("reads the fields again, and only those, when the pages are stored", async () => {
    const t = setup(failed({ counts: COUNTS }));
    await t.service.retry(ACTOR, ID, REQUEST);
    expect(t.repository.restartFields).toHaveBeenCalledWith(ID);
    expect(t.repository.restart).not.toHaveBeenCalled();
    expect(t.queue.enqueueFields).toHaveBeenCalledWith(ID, 2, "trace-retry");
    expect(t.queue.enqueue).not.toHaveBeenCalled();
    expect(t.auditor.retried).toHaveBeenCalledTimes(1);
  });

  it("reads the text again from the start when the pages are not stored", async () => {
    const t = setup(failed());
    await t.service.retry(ACTOR, ID, REQUEST);
    expect(t.repository.restart).toHaveBeenCalledWith(ID);
    expect(t.repository.restartFields).not.toHaveBeenCalled();
    expect(t.queue.enqueue).toHaveBeenCalledWith(ID, 2, "trace-retry");
    expect(t.queue.enqueueFields).not.toHaveBeenCalled();
  });

  it("says the same file is already being read when the unique index refuses a fields retry", async () => {
    const t = setup(failed({ counts: COUNTS }));
    t.repository.restartFields.mockRejectedValueOnce(
      new DocumentAlreadyStoredError(),
    );
    await expect(t.service.retry(ACTOR, ID, REQUEST)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(t.queue.enqueueFields).not.toHaveBeenCalled();
  });

  it("refuses a document that did not fail, and one that used its retries", async () => {
    for (const document of [
      failed({ status: "NEEDS_REVIEW", counts: COUNTS }),
      failed({ status: "BLOCKED_BY_POLICY", counts: COUNTS }),
      failed({ status: "UNSUPPORTED", counts: COUNTS }),
      failed({ retryCount: 3, counts: COUNTS }),
    ]) {
      const t = setup(document);
      await expect(t.service.retry(ACTOR, ID, REQUEST)).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(t.repository.restartFields).not.toHaveBeenCalled();
    }
  });
});
