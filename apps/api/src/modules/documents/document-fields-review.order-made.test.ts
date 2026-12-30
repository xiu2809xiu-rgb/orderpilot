import { describe, expect, it, vi } from "vitest";
import { ConflictError } from "../../common/domain-error.js";
import type { Database } from "../../database/database.js";
import { FixedDocumentClock } from "../../../test/support/clock.js";
import type { DocumentEvents } from "./document-events.js";
import type { DocumentFieldsReadService } from "./document-fields-read.service.js";
import type { DocumentFilingService } from "./document-filing.service.js";
import { DocumentFieldsReviewService } from "./document-fields-review.service.js";
import type { DocumentPayeeService } from "./document-payee.service.js";
import type { DocumentQueue } from "./document-queue.js";
import type { DocumentReviewAuditor } from "./document-review-auditor.js";
import { DocumentReviewRunner } from "./document-review-runner.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import type { DocumentRepository } from "./document.repository.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const ME = "0198a3c2-4b1e-7c4a-9f10-000000000001";
const NOW = new Date("2026-12-24T08:00:00.000Z");
const REQUEST: DocumentRequest = { ip: "10.0.0.1", traceId: "trace-m" };
const actor: DocumentActor = {
  userId: ME,
  role: "SUPPORT",
  displayName: "Sam Support",
  demo: false,
  sessionId: "s1",
};

function setup(row: Partial<DocumentRecord>) {
  const document = {
    id: ID,
    status: "CONFIRMED",
    version: 6,
    orderNo: null,
    deletedAt: null,
    classification: null,
    readAs: "CUSTOMER_PO",
    ...row,
  } as DocumentRecord;
  const documents = {
    lock: vi.fn(() => Promise.resolve(document)),
    findById: vi.fn(() =>
      Promise.resolve({ ...document, status: "NEEDS_REVIEW" }),
    ),
    moveReview: vi.fn(() => Promise.resolve(true)),
  };
  const gate = { open: vi.fn(() => Promise.resolve(document)) };
  const auditor = {
    refused: vi.fn(() => Promise.resolve()),
    documentReopened: vi.fn(() => Promise.resolve()),
  };
  const events = { reopened: vi.fn(() => Promise.resolve()) };
  const database = {
    transaction: <T>(work: () => Promise<T>) => work(),
  };
  const runner = new DocumentReviewRunner(
    database as unknown as Database,
    documents as unknown as DocumentRepository,
    auditor as unknown as DocumentReviewAuditor,
  );
  const service = new DocumentFieldsReviewService(
    documents as unknown as DocumentRepository,
    gate as unknown as DocumentFieldsReadService,
    auditor as unknown as DocumentReviewAuditor,
    new FixedDocumentClock(NOW),
    runner,
    {} as unknown as DocumentQueue,
    {} as unknown as DocumentFilingService,
    events as unknown as DocumentEvents,
    {} as unknown as DocumentPayeeService,
  );
  return { service, documents, auditor, events, document };
}

describe("reopening a document an order was made from", () => {
  it("is refused with order_made, writes nothing and leaves an unsampled audit row every time", async () => {
    const t = setup({ orderNo: "SO-20261224-0001" });
    for (let attempt = 0; attempt < 3; attempt++) {
      const error: unknown = await t.service
        .reopen(actor, ID, 6, REQUEST)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).details).toEqual([
        { path: "document", message: "order_made" },
      ]);
      expect((error as ConflictError).message).not.toContain("SO-2026");
    }
    expect(t.documents.moveReview).not.toHaveBeenCalled();
    expect(t.auditor.documentReopened).not.toHaveBeenCalled();
    expect(t.events.reopened).not.toHaveBeenCalled();
    expect(t.auditor.refused).toHaveBeenCalledTimes(3);
    expect(t.auditor.refused).toHaveBeenCalledWith(
      actor,
      ID,
      "order_made",
      "reopen",
      REQUEST,
      undefined,
    );
  });

  it("says order_made before stale, so a page a step behind hears why", async () => {
    const t = setup({ orderNo: "SO-20261224-0001", version: 7 });
    await expect(t.service.reopen(actor, ID, 6, REQUEST)).rejects.toMatchObject(
      { details: [{ path: "document", message: "order_made" }] },
    );
  });

  it("reopens a confirmed document with no order as before", async () => {
    const t = setup({ orderNo: null });
    await t.service.reopen(actor, ID, 6, REQUEST);
    expect(t.documents.moveReview).toHaveBeenCalled();
    expect(t.auditor.documentReopened).toHaveBeenCalled();
    // The row as it was: the event names the version that was reopened.
    expect(t.events.reopened).toHaveBeenCalledWith(
      actor,
      t.document,
      NOW,
      REQUEST,
    );
  });
});
