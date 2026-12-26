import { describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import type { Database } from "../../database/database.js";
import { HANDLING_LIMIT_MS } from "../../events/domain/delivery-policy.js";
import type { DocumentDeleteAuditor } from "./document-delete-auditor.js";
import {
  DocumentEraseService,
  ERASE_LIMIT_MS,
} from "./document-erase.service.js";
import type { DocumentEvents } from "./document-events.js";
import type { DocumentFilingService } from "./document-filing.service.js";
import type { DocumentStore } from "./document-store.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import type { DocumentRepository } from "./document.repository.js";
import { FixedDocumentClock } from "../../../test/support/clock.js";

const NOW = new Date("2026-12-17T04:00:00.000Z");
const ID = "0198f2c8-0000-7000-8000-000000000001";
const ME = "0198f2c8-0000-7000-8000-0000000000aa";

const actor: DocumentActor = {
  userId: ME,
  role: "SUPPORT",
  displayName: "Support",
  demo: false,
  sessionId: "0198f2c8-0000-7000-8000-0000000000bb",
};
const REQUEST: DocumentRequest = { ip: "127.0.0.1", traceId: "trace-1" };

function setup(
  row: Partial<DocumentRecord> | null,
  options: {
    eraseThrows?: boolean;
    objectGone?: boolean;
    alreadyMarked?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const document =
    row === null
      ? null
      : ({
          id: ID,
          status: "NEEDS_REVIEW",
          dedupeScope: `user:${ME}`,
          byteSize: 1234,
          objectKey: "documents/2026/12/x.pdf",
          sessionFamilyId: null,
          objectDeletedAt: null,
          deletedAt: null,
          deleteReasonCode: null,
          ...row,
        } as DocumentRecord);
  const documents = {
    lock: vi.fn(() => {
      calls.push("lock-document");
      return Promise.resolve(document);
    }),
    findById: vi.fn(() => Promise.resolve(document)),
    contentCountsOf: vi.fn(() =>
      Promise.resolve({ pages: 2, fields: 9, classified: 1 }),
    ),
    eraseContent: vi.fn(() => {
      calls.push("erase-content");
      if (options.eraseThrows) return Promise.reject(new Error("db"));
      return Promise.resolve(true);
    }),
    markObjectDeleted: vi.fn(() => {
      calls.push("mark-object-deleted");
      return Promise.resolve(options.alreadyMarked !== true);
    }),
  };
  const store = {
    deleteKeyQuietly: vi.fn(() => {
      calls.push("delete-file");
      return Promise.resolve(options.objectGone ?? true);
    }),
  };
  const auditor = {
    deleted: vi.fn(() => {
      calls.push("audit-deleted");
      return Promise.resolve();
    }),
    objectDeleted: vi.fn(() => {
      calls.push("audit-object-deleted");
      return Promise.resolve();
    }),
    refused: vi.fn(() => Promise.resolve()),
  };
  const filing = {
    remove: vi.fn(() => {
      calls.push("filing-removed");
      return Promise.resolve();
    }),
  };
  const events = {
    beforeErase: vi.fn(() => {
      calls.push("wait-for-handlers");
      return Promise.resolve();
    }),
    erased: vi.fn(() => {
      calls.push("events-erased");
      return Promise.resolve();
    }),
  };
  const transaction = vi.fn<
    (
      work: () => Promise<unknown>,
      options?: { readonly timeoutMs?: number },
    ) => Promise<unknown>
  >(async (work) => {
    calls.push("begin");
    const result = await work();
    calls.push("commit");
    return result;
  });
  const service = new DocumentEraseService(
    documents as unknown as DocumentRepository,
    store as unknown as DocumentStore,
    auditor as unknown as DocumentDeleteAuditor,
    new FixedDocumentClock(NOW),
    { transaction } as unknown as Database,
    filing as unknown as DocumentFilingService,
    events as unknown as DocumentEvents,
  );
  return {
    service,
    documents,
    store,
    auditor,
    calls,
    filing,
    events,
    transaction,
  };
}

describe("DocumentEraseService.deleteOwn", () => {
  it("removes the file only after the transaction has committed, and audits the delete inside it", async () => {
    const t = setup({});
    await t.service.deleteOwn(actor, ID, REQUEST);
    expect(t.calls).toEqual([
      "begin",
      "wait-for-handlers",
      "lock-document",
      "erase-content",
      "filing-removed",
      "events-erased",
      "audit-deleted",
      "commit",
      "delete-file",
      "mark-object-deleted",
      "audit-object-deleted",
    ]);
  });

  it("has time to wait for a handler of the document's events, and to erase after that", async () => {
    const t = setup({});
    await t.service.deleteOwn(actor, ID, REQUEST);
    expect(t.transaction.mock.calls[0]?.[1]).toEqual({
      timeoutMs: ERASE_LIMIT_MS,
    });
    expect(ERASE_LIMIT_MS).toBeGreaterThanOrEqual(HANDLING_LIMIT_MS + 5_000);
  });

  it("audits how many type rows went with the content", async () => {
    const t = setup({});
    await t.service.deleteOwn(actor, ID, REQUEST);
    expect(t.auditor.deleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ pages: 2, fields: 9, classified: 1 }),
      expect.anything(),
    );
  });

  it("keeps the file when the transaction fails, so a row that is still there never loses its file", async () => {
    const t = setup({}, { eraseThrows: true });
    await expect(t.service.deleteOwn(actor, ID, REQUEST)).rejects.toThrow("db");
    expect(t.store.deleteKeyQuietly).not.toHaveBeenCalled();
    expect(t.auditor.deleted).not.toHaveBeenCalled();
  });

  it("leaves a tombstone the sweep can find when the file could not be removed: not marked, not audited, and still a 200", async () => {
    const t = setup({}, { objectGone: false });
    const answer = await t.service.deleteOwn(actor, ID, REQUEST);
    expect(answer).toEqual({
      id: ID,
      status: "DELETED",
      deletedAt: NOW.toISOString(),
    });
    expect(t.documents.markObjectDeleted).not.toHaveBeenCalled();
    expect(t.auditor.objectDeleted).not.toHaveBeenCalled();
  });

  it("refuses a confirmed document with 409 and an audit row, and erases nothing", async () => {
    const t = setup({ status: "CONFIRMED" });
    await expect(
      t.service.deleteOwn(actor, ID, REQUEST),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(t.documents.eraseContent).not.toHaveBeenCalled();
    expect(t.events.erased).not.toHaveBeenCalled();
    expect(t.store.deleteKeyQuietly).not.toHaveBeenCalled();
    expect(t.auditor.refused).toHaveBeenCalledWith(
      actor,
      ID,
      "document_confirmed",
      REQUEST,
    );
  });

  it("refuses a confirmed document that an order was made from, as any confirmed one: Reopen is closed too", async () => {
    const t = setup({ status: "CONFIRMED", orderNo: "SO-20261224-0001" });
    await expect(
      t.service.deleteOwn(actor, ID, REQUEST),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(t.documents.eraseContent).not.toHaveBeenCalled();
    expect(t.store.deleteKeyQuietly).not.toHaveBeenCalled();
  });

  it("answers a second delete as the first, with the first's time, and writes and removes nothing", async () => {
    const first = new Date("2026-12-16T10:00:00.000Z");
    const t = setup({ status: "DELETED", deletedAt: first });
    expect(await t.service.deleteOwn(actor, ID, REQUEST)).toEqual({
      id: ID,
      status: "DELETED",
      deletedAt: first.toISOString(),
    });
    expect(t.documents.eraseContent).not.toHaveBeenCalled();
    expect(t.auditor.deleted).not.toHaveBeenCalled();
    expect(t.store.deleteKeyQuietly).not.toHaveBeenCalled();
  });

  it("answers someone else's upload, a deleted one included, and an unknown id with the same 404", async () => {
    for (const row of [
      { dedupeScope: "user:0198f2c8-0000-7000-8000-0000000000cc" },
      { status: "DELETED" as const, dedupeScope: "user:other" },
      null,
    ]) {
      const t = setup(row);
      await expect(
        t.service.deleteOwn(actor, ID, REQUEST),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(t.documents.eraseContent).not.toHaveBeenCalled();
      expect(t.auditor.refused).toHaveBeenCalledWith(
        actor,
        ID,
        "not_found",
        REQUEST,
      );
    }
  });

  it("deletes as the person, with the person's id on the row, whatever a caller might want", async () => {
    const t = setup({});
    await t.service.deleteOwn(actor, ID, REQUEST);
    expect(t.documents.eraseContent).toHaveBeenCalledWith(ID, {
      now: NOW,
      reason: "PERSON",
      deletedById: ME,
    });
  });
});

describe("DocumentEraseService.purge", () => {
  it("erases as the system with no person on the row, for any scope", async () => {
    const t = setup({ dedupeScope: "user:someone-else" });
    expect(await t.service.purge(ID, "sweep-1")).toBe("erased");
    expect(t.documents.eraseContent).toHaveBeenCalledWith(ID, {
      now: NOW,
      reason: "RETENTION",
      deletedById: null,
    });
    expect(t.auditor.deleted).toHaveBeenCalledWith(
      { kind: "system", name: "document-retention" },
      expect.objectContaining({ reason: "RETENTION", demoSession: false }),
      { ip: null, traceId: "sweep-1" },
    );
  });

  it("skips a document confirmed since it was looked at, without an error and without an audit row of a refusal", async () => {
    const t = setup({ status: "CONFIRMED" });
    expect(await t.service.purge(ID, "sweep-1")).toBe("skipped");
    expect(t.documents.eraseContent).not.toHaveBeenCalled();
    expect(t.auditor.refused).not.toHaveBeenCalled();
  });

  it("skips a document that is gone or already deleted", async () => {
    expect(await setup(null).service.purge(ID, "t")).toBe("skipped");
    expect(
      await setup({ status: "DELETED", deletedAt: NOW }).service.purge(ID, "t"),
    ).toBe("skipped");
  });
});

describe("DocumentEraseService audit facts", () => {
  it("says demoSession from the row's session family, on both paths", async () => {
    const family = "0198f2c8-0000-7000-8000-0000000000cc";
    const person = setup({ sessionFamilyId: family });
    await person.service.deleteOwn(actor, ID, REQUEST);
    expect(person.auditor.deleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ demoSession: true }),
      expect.anything(),
    );
    const sweep = setup({ sessionFamilyId: family });
    await sweep.service.purge(ID, "sweep-1");
    expect(sweep.auditor.deleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ demoSession: true }),
      expect.anything(),
    );
  });

  it("writes the object-deleted row only for the call that marked the file", async () => {
    const t = setup(
      { status: "DELETED", deletedAt: NOW, deleteReasonCode: "PERSON" },
      { alreadyMarked: true },
    );
    expect(await t.service.finishObject(ID, "sweep-3")).toBe(true);
    expect(t.documents.markObjectDeleted).toHaveBeenCalled();
    expect(t.auditor.objectDeleted).not.toHaveBeenCalled();
  });
});

describe("DocumentEraseService.finishObject", () => {
  it("removes the file of a tombstone that still has one, once", async () => {
    const t = setup({
      status: "DELETED",
      deletedAt: NOW,
      deleteReasonCode: "PERSON",
    });
    expect(await t.service.finishObject(ID, "sweep-2")).toBe(true);
    expect(t.auditor.objectDeleted).toHaveBeenCalledWith(
      { kind: "system", name: "document-retention" },
      { documentId: ID, reason: "PERSON" },
      "sweep-2",
    );
  });

  it("does nothing for a tombstone whose file is gone, and for a row that is not a tombstone", async () => {
    expect(
      await setup({
        status: "DELETED",
        deletedAt: NOW,
        objectDeletedAt: NOW,
      }).service.finishObject(ID, "t"),
    ).toBe(false);
    const live = setup({});
    expect(await live.service.finishObject(ID, "t")).toBe(false);
    expect(live.store.deleteKeyQuietly).not.toHaveBeenCalled();
  });
});
