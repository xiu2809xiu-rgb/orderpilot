import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ROLES,
  documentDeletedResponseSchema,
  documentFieldReviewPath,
  documentFieldsPath,
  documentPath,
  documentConfirmPath,
  documentReopenPath,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  type DocumentStatus,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import { DocumentClock } from "../../src/modules/documents/document-clock.js";
import { DocumentEraseService } from "../../src/modules/documents/document-erase.service.js";
import { DocumentFieldsService } from "../../src/modules/documents/document-fields.service.js";
import { DocumentRepository } from "../../src/modules/documents/document.repository.js";
import { DocumentStore } from "../../src/modules/documents/document-store.js";
import { DocumentSweepService } from "../../src/modules/documents/document-sweep.service.js";
import { DocumentTextService } from "../../src/modules/documents/document-text.service.js";
import { LlmGateway } from "../../src/modules/ai/llm-gateway.js";
import { auditEvents, call, demoSignIn } from "../support/auth.js";
import type { Browser } from "../support/auth.js";
import {
  documentRows,
  getDocument,
  getDocumentFile,
  listObjectKeys,
  postDocument,
  prismaOf,
} from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only: the demo POs of apps/web/public/demo-documents, read by
// the Mock AI, which needs no key. Each test signs in as a new demo visitor, so
// the same file is its own document every time (a scope is one visitor's).

const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};
const PO = "po-boxed-so-0102.pdf";
const FILE_NAME = "private-customer-name-4412.pdf";
const NO_SUCH = "0198f2c8-0000-7000-8000-000000000000";
const DAY = 24 * 60 * 60 * 1000;

const demoPdf = (name: string): Buffer =>
  readFileSync(
    resolve(import.meta.dirname, "../../../web/public/demo-documents", name),
  );

const deleteCall = (t: TestApp, b: Browser | null, id: string) =>
  call(t, b, "delete", documentPath(id), { csrf: true });

const rowsOf = async (t: TestApp, action: string) =>
  (await auditEvents(t)).filter((e) => e.action === action);

/** What stays of an upload: every row that holds a part of its content. */
async function contentOf(t: TestApp, id: string) {
  const db = prismaOf(t);
  return {
    pages: await db.documentPage.count({ where: { documentId: id } }),
    extractions: await db.documentExtraction.count({
      where: { documentId: id },
    }),
    fields: await db.documentField.count({
      where: { extraction: { documentId: id } },
    }),
  };
}

describe("deleting an upload, and retention (ADR 0090)", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  async function waitFor(b: Browser, id: string, statuses: DocumentStatus[]) {
    return vi.waitFor(
      async () => {
        const res = await getDocument(t, b, id);
        expect(res.status).toBe(200);
        const current = documentViewResponseSchema.parse(res.body).data;
        expect(statuses).toContain(current.status);
        return current;
      },
      { timeout: 25_000, interval: 150 },
    );
  }

  /** A new visitor with a PO read and waiting for review. */
  async function fresh(role: Role = "SUPPORT") {
    const browser = await demoSignIn(t, role);
    const res = await postDocument(t, browser, demoPdf(PO), {
      attested: true,
      fileName: FILE_NAME,
    });
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    await waitFor(browser, id, ["NEEDS_REVIEW"]);
    return { browser, id };
  }

  const rowOf = (id: string) =>
    prismaOf(t).document.findUniqueOrThrow({ where: { id } });

  // ---- who may ----------------------------------------------------------------------------

  it("answers 401 with no session, and every other role 403 at the guard, audited, with the upload untouched", async () => {
    const { id } = await fresh();
    const keys = await listObjectKeys();
    expect((await deleteCall(t, null, id)).status).toBe(401);

    const others = ROLES.filter((role) => role !== "SUPPORT");
    for (const role of others) {
      const browser = await demoSignIn(t, role);
      const res = await deleteCall(t, browser, id);
      expect(res.status, role).toBe(403);
      expect(errorEnvelopeSchema.parse(res.body).error.code).toBe("FORBIDDEN");
    }
    const refusals = (await rowsOf(t, "auth.permission.refused")).filter(
      (e) =>
        (e.changes as { permission?: string }).permission ===
        "documents.delete",
    );
    expect(refusals.length).toBeGreaterThanOrEqual(others.length);
    expect((await rowOf(id)).status).toBe("NEEDS_REVIEW");
    expect(await listObjectKeys()).toEqual(keys);
  });

  it("answers 404 in one shape for someone else's upload and for an unknown id, audits both, and leaves the other visitor's upload whole", async () => {
    const mine = await fresh();
    const other = await demoSignIn(t, "SUPPORT");
    const before = await contentOf(t, mine.id);

    const someoneElses = await deleteCall(t, other, mine.id);
    const unknown = await deleteCall(t, other, NO_SUCH);
    expect(someoneElses.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(errorEnvelopeSchema.parse(someoneElses.body).error.code).toBe(
      "NOT_FOUND",
    );
    expect(errorEnvelopeSchema.parse(someoneElses.body).error.message).toBe(
      errorEnvelopeSchema.parse(unknown.body).error.message,
    );

    const refused = await rowsOf(t, "document.delete-refused");
    for (const id of [mine.id, NO_SUCH]) {
      const row = refused.find((e) => e.entityId === id);
      expect(row?.changes, id).toMatchObject({
        reasonCode: "not_found",
        route: "delete",
        outcome: "refused",
      });
    }
    expect((await rowOf(mine.id)).status).toBe("NEEDS_REVIEW");
    expect(await contentOf(t, mine.id)).toEqual(before);
  });

  // ---- what goes, what stays --------------------------------------------------------------

  it("removes the file, the text and the fields at once, keeps a tombstone with no name, and audits it with ids and counts only", async () => {
    const { browser, id } = await fresh();
    const before = await rowOf(id);
    const content = await contentOf(t, id);
    expect(content.pages).toBeGreaterThan(0);
    expect(content.fields).toBeGreaterThan(0);
    // A type row stands for the one the fields job writes from A-1 on (ADR 0095): it goes with the content.
    await prismaOf(t).documentClassification.create({
      data: {
        documentId: id,
        runNo: 1,
        mock: true,
        model: "mock",
        promptVersion: "classify-document/1",
        type: "CUSTOMER_PO",
        certainty: "clear",
        confidence: 0.95,
        evidence: "exact",
      },
    });
    // The file is there before: a missing key afterwards proves a deletion, not a key built wrong.
    expect(await listObjectKeys()).toContain(before.objectKey);
    const usageBefore = await prismaOf(t).aiUsageRecord.count({
      where: { documentId: id },
    });
    const trail = await auditEvents(t);

    const res = await deleteCall(t, browser, id);
    expect(res.status).toBe(200);
    const { data } = documentDeletedResponseSchema.parse(res.body);
    expect(data).toMatchObject({ id, status: "DELETED" });

    expect(await listObjectKeys()).not.toContain(before.objectKey);
    expect(await contentOf(t, id)).toEqual({
      pages: 0,
      extractions: 0,
      fields: 0,
    });
    const tomb = await rowOf(id);
    expect(tomb).toMatchObject({
      status: "DELETED",
      fileName: "",
      deleteReasonCode: "PERSON",
      deletedById: browser.session.user.id,
      pageCount: null,
      segmentCount: null,
      charCount: null,
      hiddenCount: null,
      sha256: before.sha256,
      dedupeScope: before.dedupeScope,
      createdAt: before.createdAt,
    });
    expect(tomb.deletedAt?.toISOString()).toBe(data.deletedAt);
    expect(tomb.objectDeletedAt).not.toBeNull();
    expect(tomb.runNo).toBe(before.runNo + 1);
    expect(tomb.version).toBe(before.version + 1);
    // Usage rows outlive the upload on purpose.
    expect(
      await prismaOf(t).aiUsageRecord.count({ where: { documentId: id } }),
    ).toBe(usageBefore);

    const deleted = (await rowsOf(t, "document.deleted")).filter(
      (e) => e.entityId === id,
    );
    expect(deleted).toHaveLength(1);
    expect(deleted[0]?.actor).toMatchObject({
      kind: "user",
      userId: browser.session.user.id,
      role: "SUPPORT",
    });
    expect(deleted[0]?.changes).toEqual({
      documentId: id,
      byteSize: before.byteSize,
      statusBefore: "NEEDS_REVIEW",
      reasonCode: "PERSON",
      pagesErased: content.pages,
      fieldsErased: content.fields,
      classifiedErased: 1,
      demoSession: true,
    });
    expect(
      await prismaOf(t).documentClassification.count({
        where: { documentId: id },
      }),
    ).toBe(0);
    expect(JSON.stringify(deleted[0])).not.toContain(FILE_NAME);
    expect(JSON.stringify(deleted[0])).not.toContain(before.sha256);
    const gone = (await rowsOf(t, "document.object-deleted")).filter(
      (e) => e.entityId === id,
    );
    expect(gone).toHaveLength(1);

    // The trail only grew: every earlier row is as it was, and the chain verifies.
    const after = await auditEvents(t);
    expect(after.slice(0, trail.length).map((e) => e.hash)).toEqual(
      trail.map((e) => e.hash),
    );
    expect((await t.app.get(AuditService).verify()).ok).toBe(true);
  });

  it("answers 404 on every read and every decision for a deleted upload, in the shape of an unknown id", async () => {
    const { browser, id } = await fresh();
    expect((await deleteCall(t, browser, id)).status).toBe(200);
    const unknown = errorEnvelopeSchema.parse(
      (await getDocument(t, browser, NO_SUCH)).body,
    ).error;

    const calls = [
      getDocument(t, browser, id),
      call(t, browser, "get", `${documentPath(id)}/pages`),
      call(t, browser, "get", documentFieldsPath(id)),
      getDocumentFile(t, browser, id),
      call(t, browser, "put", documentFieldReviewPath(id, "poNumber"), {
        csrf: true,
        body: { action: "confirm", fieldVersion: 1 },
      }),
      call(t, browser, "post", documentConfirmPath(id), {
        csrf: true,
        body: { documentVersion: 1 },
      }),
      call(t, browser, "post", documentReopenPath(id), {
        csrf: true,
        body: { documentVersion: 1 },
      }),
      call(t, browser, "post", `${documentPath(id)}/retry`, { csrf: true }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(404);
      expect(errorEnvelopeSchema.parse(res.body).error.message).toBe(
        unknown.message,
      );
    }
    expect((await rowOf(id)).status).toBe("DELETED");
    expect(await contentOf(t, id)).toEqual({
      pages: 0,
      extractions: 0,
      fields: 0,
    });
  });

  it("answers a second delete 200 with the time of the first, and writes no second event", async () => {
    const { browser, id } = await fresh();
    const first = documentDeletedResponseSchema.parse(
      (await deleteCall(t, browser, id)).body,
    ).data;
    const second = await deleteCall(t, browser, id);
    expect(second.status).toBe(200);
    expect(documentDeletedResponseSchema.parse(second.body).data).toEqual(
      first,
    );
    expect(
      (await rowsOf(t, "document.deleted")).filter((e) => e.entityId === id),
    ).toHaveLength(1);
  });

  it("writes one event when two deletes arrive together, and the loser answers 200 and writes nothing", async () => {
    const { browser, id } = await fresh();
    const [a, b] = await Promise.all([
      deleteCall(t, browser, id),
      deleteCall(t, browser, id),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(
      (await rowsOf(t, "document.deleted")).filter((e) => e.entityId === id),
    ).toHaveLength(1);
    expect(
      (await rowsOf(t, "document.object-deleted")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(1);
  });

  it("does not answer 200 to another visitor for an upload that was deleted: it is 404, as an unknown id is", async () => {
    const mine = await fresh();
    expect((await deleteCall(t, mine.browser, mine.id)).status).toBe(200);
    const other = await demoSignIn(t, "SUPPORT");
    expect((await deleteCall(t, other, mine.id)).status).toBe(404);
  });

  // ---- a confirmed document ---------------------------------------------------------------

  it("refuses a confirmed document with 409 document_confirmed, audits it, and deletes it after a reopen", async () => {
    const { browser, id } = await fresh();
    await prismaOf(t).documentField.updateMany({
      where: { extraction: { documentId: id } },
      data: { reviewStatus: "PENDING" },
    });
    const version = (await rowOf(id)).version;
    // Confirm through the repository's own move, as the review service does.
    const moved = await t.app
      .get(DocumentRepository)
      .moveReview(id, { from: "NEEDS_REVIEW", to: "CONFIRMED" }, version, {
        userId: browser.session.user.id,
        at: new Date(),
      });
    expect(moved).toBe(true);
    const keys = await listObjectKeys();

    const refused = await deleteCall(t, browser, id);
    expect(refused.status).toBe(409);
    expect(errorEnvelopeSchema.parse(refused.body).error.details).toEqual([
      { path: "document", message: "document_confirmed" },
    ]);
    expect((await rowOf(id)).status).toBe("CONFIRMED");
    expect(await listObjectKeys()).toEqual(keys);
    expect(
      (await rowsOf(t, "document.delete-refused")).find(
        (e) => e.entityId === id,
      )?.changes,
    ).toMatchObject({ reasonCode: "document_confirmed" });

    const reopened = await call(t, browser, "post", documentReopenPath(id), {
      csrf: true,
      body: { documentVersion: (await rowOf(id)).version },
    });
    expect(reopened.status).toBe(200);
    expect((await deleteCall(t, browser, id)).status).toBe(200);
    expect((await rowOf(id)).status).toBe("DELETED");
  });

  it("lets no move of the lifecycle touch a tombstone: every claim, end, restart, bump and review move writes nothing", async () => {
    const { browser, id } = await fresh();
    expect((await deleteCall(t, browser, id)).status).toBe(200);
    const tomb = await rowOf(id);
    const documents = t.app.get(DocumentRepository);
    const now = new Date();
    const counts = { pages: 1, segments: 1, characters: 1, hidden: 0 };
    const stop = {
      status: "FAILED" as const,
      reasonCode: "timed_out" as const,
      traceId: "late",
      now,
    };

    expect(await documents.claimRun(id, tomb.runNo, now)).toBeNull();
    expect(await documents.endRun(id, tomb.runNo, stop)).toBe(false);
    expect(
      await documents.endReading(id, tomb.runNo, { counts, traceId: "x", now }),
    ).toBe(false);
    expect(await documents.bumpRun(id, tomb.runNo)).toBeNull();
    expect(await documents.restart(id)).toBeNull();
    expect(await documents.restartFields(id)).toBeNull();
    expect(await documents.claimFields(id, tomb.runNo, now)).toBeNull();
    expect(await documents.endFields(id, tomb.runNo, stop)).toBe(false);
    expect(await documents.bumpFieldsRun(id, tomb.runNo)).toBeNull();
    expect(await documents.queueVision(id, tomb.runNo, 1, now)).toBe(false);
    expect(await documents.claimVision(id, tomb.runNo, now)).toBeNull();
    expect(
      await documents.endVision(id, tomb.runNo, { counts, traceId: "x", now }),
    ).toBe(false);
    expect(await documents.bumpVisionRun(id, tomb.runNo, now)).toBeNull();
    for (const move of [
      { from: "NEEDS_REVIEW", to: "CONFIRMED" },
      { from: "CONFIRMED", to: "NEEDS_REVIEW" },
    ] as const) {
      expect(
        await documents.moveReview(id, move, tomb.version, {
          userId: browser.session.user.id,
          at: now,
        }),
      ).toBe(false);
    }
    expect(await rowOf(id)).toEqual(tomb);
  });

  // ---- a job that is still running --------------------------------------------------------

  it("leaves no extraction and no field when the upload is deleted while the model answers, and the late job ends as skipped", async () => {
    const { browser, id } = await fresh();
    // Back to a document whose fields are being read: pages stored, extraction not yet.
    await prismaOf(t).documentExtraction.deleteMany({
      where: { documentId: id },
    });
    const row = await rowOf(id);
    await prismaOf(t).document.update({
      where: { id },
      data: {
        status: "EXTRACTING",
        fieldsStartedAt: null,
        fieldsFinishedAt: null,
      },
    });
    const gateway = t.app.get(LlmGateway);
    const original = gateway.generateObject.bind(gateway);
    const spy = vi
      .spyOn(gateway, "generateObject")
      .mockImplementation(async (...args) => {
        const answer = await original(...args);
        // The delete commits between the start of the job and its write.
        expect((await deleteCall(t, browser, id)).status).toBe(200);
        return answer;
      });
    try {
      const outcome = await t.app
        .get(DocumentFieldsService)
        .run(id, row.runNo, "late-fields-job");
      expect(outcome).toBe("skipped");
    } finally {
      spy.mockRestore();
    }
    expect(await contentOf(t, id)).toEqual({
      pages: 0,
      extractions: 0,
      fields: 0,
    });
    expect((await rowOf(id)).status).toBe("DELETED");
  });

  it("stores no page when the upload is deleted while its file is being read, and the late job ends as skipped", async () => {
    const browser = await demoSignIn(t, "SUPPORT");
    // A second reader would race the job below: read nothing until the test says so.
    const res = await postDocument(
      t,
      browser,
      demoPdf("po-branded-so-0101.pdf"),
      {
        attested: true,
        fileName: FILE_NAME,
      },
    );
    const id = (res.body as { data: { id: string } }).data.id;
    await waitFor(browser, id, ["NEEDS_REVIEW"]);
    await prismaOf(t).documentExtraction.deleteMany({
      where: { documentId: id },
    });
    await prismaOf(t).documentPage.deleteMany({ where: { documentId: id } });
    await prismaOf(t).document.update({
      where: { id },
      data: {
        status: "UPLOADED",
        pageCount: null,
        segmentCount: null,
        charCount: null,
        hiddenCount: null,
        readStartedAt: null,
        readFinishedAt: null,
      },
    });
    const runNo = (await rowOf(id)).runNo;
    const store = t.app.get(DocumentStore);
    const original = store.read.bind(store);
    const spy = vi.spyOn(store, "read").mockImplementation(async (key) => {
      const bytes = await original(key);
      expect((await deleteCall(t, browser, id)).status).toBe(200);
      return bytes;
    });
    try {
      const outcome = await t.app
        .get(DocumentTextService)
        .run(id, runNo, "late-read-job");
      expect(outcome).toBe("skipped");
    } finally {
      spy.mockRestore();
    }
    expect(await contentOf(t, id)).toEqual({
      pages: 0,
      extractions: 0,
      fields: 0,
    });
    expect((await rowOf(id)).status).toBe("DELETED");
  });

  // ---- the sweep: retries, tombstones, retention ------------------------------------------

  it("keeps a tombstone whose file could not be removed, and the sweep removes the file later and audits it once", async () => {
    const { browser, id } = await fresh();
    const key = (await rowOf(id)).objectKey;
    const store = t.app.get(DocumentStore);
    const spy = vi
      .spyOn(store, "deleteKeyQuietly")
      .mockResolvedValueOnce(false);
    try {
      expect((await deleteCall(t, browser, id)).status).toBe(200);
    } finally {
      spy.mockRestore();
    }
    expect((await rowOf(id)).objectDeletedAt).toBeNull();
    expect(await listObjectKeys()).toContain(key);
    expect(
      (await rowsOf(t, "document.object-deleted")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(0);

    const report = await t.app.get(DocumentSweepService).sweep();
    expect(report.deletedObjectsRetried).toBeGreaterThanOrEqual(1);
    expect((await rowOf(id)).objectDeletedAt).not.toBeNull();
    expect(await listObjectKeys()).not.toContain(key);
    expect(
      (await rowsOf(t, "document.object-deleted")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(1);
  });

  it("removes a tombstone only when its file is gone and the upload limits no longer count it", async () => {
    const { browser, id } = await fresh();
    expect((await deleteCall(t, browser, id)).status).toBe(200);
    const sweep = t.app.get(DocumentSweepService);
    const clock = t.app.get(DocumentClock);

    // Still inside the day: it counts, so it stays.
    await sweep.sweep();
    expect(await prismaOf(t).document.count({ where: { id } })).toBe(1);

    // File not gone: it stays whatever its age.
    const created = (await rowOf(id)).createdAt;
    const later = vi
      .spyOn(clock, "now")
      .mockReturnValue(new Date(created.getTime() + DAY + 1000));
    const store = t.app.get(DocumentStore);
    const stuck = vi.spyOn(store, "deleteKeyQuietly").mockResolvedValue(false);
    try {
      await prismaOf(t).document.update({
        where: { id },
        data: { objectDeletedAt: null },
      });
      await sweep.sweep();
      expect(await prismaOf(t).document.count({ where: { id } })).toBe(1);
      stuck.mockRestore();
      // The file goes on the next try, and then the tombstone: older than the limits look back.
      const report = await sweep.sweep();
      expect(report.deletedObjectsRetried).toBeGreaterThanOrEqual(1);
      expect(report.tombstonesRemoved).toBeGreaterThanOrEqual(1);
    } finally {
      stuck.mockRestore();
      later.mockRestore();
    }
    expect(await prismaOf(t).document.count({ where: { id } })).toBe(0);
    // The record of what was done is the audit trail's, and it stays.
    expect(
      (await rowsOf(t, "document.deleted")).filter((e) => e.entityId === id),
    ).toHaveLength(1);
    expect((await t.app.get(AuditService).verify()).ok).toBe(true);
  });

  it("removes an unconfirmed upload past its life, with the system as the actor, and keeps a young one, a confirmed one and a deleted one", async () => {
    const sweep = t.app.get(DocumentSweepService);
    const old = await fresh();
    const young = await fresh();
    const confirmed = await fresh();
    const veryOld = new Date(Date.now() - 40 * DAY);
    const sixDays = new Date(Date.now() - 6 * DAY);
    const confirmedAt = new Date();
    await prismaOf(t).document.update({
      where: { id: old.id },
      data: { createdAt: veryOld },
    });
    await prismaOf(t).document.update({
      where: { id: young.id },
      data: { createdAt: sixDays },
    });
    await prismaOf(t).document.update({
      where: { id: confirmed.id },
      data: {
        createdAt: veryOld,
        status: "CONFIRMED",
        confirmedAt,
        confirmedById: confirmed.browser.session.user.id,
      },
    });

    const oldKey = (await rowOf(old.id)).objectKey;
    const report = await sweep.sweep();
    expect(report.purged).toBeGreaterThanOrEqual(1);
    // Past the day the limits look back, the tombstone goes in the same sweep: no row, no file, no content.
    expect(await prismaOf(t).document.count({ where: { id: old.id } })).toBe(0);
    expect(await listObjectKeys()).not.toContain(oldKey);
    expect(await contentOf(t, old.id)).toEqual({
      pages: 0,
      extractions: 0,
      fields: 0,
    });
    expect((await rowOf(young.id)).status).toBe("NEEDS_REVIEW");
    expect((await rowOf(confirmed.id)).status).toBe("CONFIRMED");
    expect((await contentOf(t, confirmed.id)).fields).toBeGreaterThan(0);

    const event = (await rowsOf(t, "document.deleted")).find(
      (e) => e.entityId === old.id,
    );
    expect(event?.actor).toEqual({
      kind: "system",
      name: "document-retention",
    });
    expect(event?.changes).toMatchObject({ reasonCode: "RETENTION" });
  });

  it("records a retention removal on the row as the system's: no person, the reason RETENTION, no name", async () => {
    const { id } = await fresh();
    expect(
      await t.app.get(DocumentEraseService).purge(id, "direct-retention"),
    ).toBe("erased");
    expect(await rowOf(id)).toMatchObject({
      status: "DELETED",
      deleteReasonCode: "RETENTION",
      deletedById: null,
      fileName: "",
    });
    expect(
      await t.app.get(DocumentEraseService).purge(id, "direct-retention"),
    ).toBe("skipped");
  });

  it("gives an upload nobody stated to be synthetic the shorter life", async () => {
    const browser = await demoSignIn(t, "SUPPORT");
    const res = await postDocument(t, browser, demoPdf(PO), {
      fileName: FILE_NAME,
    });
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    const attested = await fresh();
    const eightDays = new Date(Date.now() - 8 * DAY);
    await prismaOf(t).document.updateMany({
      where: { id: { in: [id, attested.id] } },
      data: { createdAt: eightDays },
    });
    await t.app.get(DocumentSweepService).sweep();
    // Removed, tombstone and all, because it is older than the day the limits look back.
    expect(await prismaOf(t).document.count({ where: { id } })).toBe(0);
    expect((await rowOf(attested.id)).status).toBe("NEEDS_REVIEW");
  });

  it("skips an upload confirmed since the sweep looked, and goes on with the rest of its batch", async () => {
    const sweep = t.app.get(DocumentSweepService);
    const first = await fresh();
    const second = await fresh();
    await prismaOf(t).document.update({
      where: { id: first.id },
      data: {
        status: "CONFIRMED",
        confirmedAt: new Date(),
        confirmedById: first.browser.session.user.id,
      },
    });
    const documents = t.app.get(DocumentRepository);
    const spy = vi
      .spyOn(documents, "expiredForRetention")
      .mockResolvedValue([{ id: first.id }, { id: second.id }]);
    try {
      const report = await sweep.sweep();
      expect(report.purged).toBe(1);
    } finally {
      spy.mockRestore();
    }
    expect((await rowOf(first.id)).status).toBe("CONFIRMED");
    expect((await rowOf(second.id)).status).toBe("DELETED");
    expect(
      await t.app.get(DocumentEraseService).purge(first.id, "second-look"),
    ).toBe("skipped");
  });

  it("holds the rows of every delete to the checks of the database", async () => {
    const { id } = await fresh();
    const db = prismaOf(t);
    // DELETED with no time, a time with no status, and a reason with no person all refuse.
    await expect(
      db.document.update({ where: { id }, data: { status: "DELETED" } }),
    ).rejects.toThrow(/Document_deleted_iff_dated/);
    await expect(
      db.document.update({ where: { id }, data: { deletedAt: new Date() } }),
    ).rejects.toThrow(/Document_deleted_iff_dated/);
    await expect(
      db.document.update({
        where: { id },
        data: {
          status: "DELETED",
          deletedAt: new Date(),
          deleteReasonCode: "PERSON",
        },
      }),
    ).rejects.toThrow(/Document_delete_reason_is_known/);
    await expect(
      db.document.update({
        where: { id },
        data: {
          status: "DELETED",
          deletedAt: new Date(),
          deleteReasonCode: "RETENTION",
          deletedById: NO_SUCH,
        },
      }),
    ).rejects.toThrow(/Document_delete_reason_is_known/);
    expect((await rowOf(id)).status).toBe("NEEDS_REVIEW");
  });

  it("keeps tombstones out of the one-unfinished-per-file index: the same file may be a tombstone and a new upload", async () => {
    const { browser, id } = await fresh();
    const before = await rowOf(id);
    expect((await deleteCall(t, browser, id)).status).toBe(200);
    const again = await postDocument(t, browser, demoPdf(PO), {
      attested: true,
      fileName: FILE_NAME,
    });
    expect(again.status).toBe(202);
    const data = documentViewResponseSchema.parse(again.body).data;
    expect(data.id).not.toBe(id);
    const rows = (await documentRows(t)).filter(
      (r) => r.sha256 === before.sha256 && r.dedupeScope === before.dedupeScope,
    );
    expect(rows.map((r) => r.status).sort()).toContain("DELETED");
    expect(rows).toHaveLength(2);
  });
});

describe("deleting an upload does not free the upload limits (ADR 0090)", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      DOCUMENT_UPLOADS_PER_HOUR: "2",
      DOCUMENT_UPLOADS_PER_DAY: "5",
    });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("still counts a deleted upload toward the hour", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const ids: string[] = [];
    // Two different files, so neither is a duplicate of the other.
    for (const name of ["po-boxed-so-0102.pdf", "po-branded-so-0101.pdf"]) {
      const res = await postDocument(t, support, demoPdf(name), {
        attested: true,
      });
      expect(res.status).toBe(202);
      ids.push((res.body as { data: { id: string } }).data.id);
    }
    expect((await deleteCall(t, support, ids[0] ?? "")).status).toBe(200);
    const third = await postDocument(
      t,
      support,
      demoPdf("po-letter-so-0119.pdf"),
      {
        attested: true,
      },
    );
    expect(third.status).toBe(429);
    expect(errorEnvelopeSchema.parse(third.body).error.code).toBe(
      "RATE_LIMITED",
    );
  });
});

describe("retention switched off (ADR 0090)", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      ...READING,
      DOCUMENT_RETENTION_DAYS: "0",
      DOCUMENT_REAL_RETENTION_DAYS: "0",
    });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("removes nothing, however old, when both lives are 0", async () => {
    const browser = await demoSignIn(t, "SUPPORT");
    const res = await postDocument(t, browser, demoPdf(PO), {
      attested: true,
      fileName: FILE_NAME,
    });
    const id = (res.body as { data: { id: string } }).data.id;
    await vi.waitFor(
      async () => {
        const row = await prismaOf(t).document.findUniqueOrThrow({
          where: { id },
        });
        expect(row.status).toBe("NEEDS_REVIEW");
      },
      { timeout: 25_000, interval: 150 },
    );
    await prismaOf(t).document.update({
      where: { id },
      data: { createdAt: new Date(Date.now() - 400 * DAY) },
    });
    const report = await t.app.get(DocumentSweepService).sweep();
    expect(report.purged).toBe(0);
    expect(
      (await prismaOf(t).document.findUniqueOrThrow({ where: { id } })).status,
    ).toBe("NEEDS_REVIEW");
  });
});
