import {
  DOCUMENT_LIMITS,
  DOCUMENT_REFUSALS,
  documentUploadResponseSchema,
  documentViewResponseSchema,
  errorEnvelopeSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentRepository } from "../../src/modules/documents/document.repository.js";
import { ObjectStorage } from "../../src/storage/object-storage.js";
import {
  auditEvents,
  demoSignIn,
  emailForRole,
  passwordSignIn,
  type Browser,
} from "../support/auth.js";
import {
  documentRows,
  getDocument,
  listObjectKeys,
  makePdf,
  noise,
  postDocument,
  prismaOf,
  rawPostDocument,
} from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

interface Envelope {
  data?: unknown;
  error?: { code: string; details: { path: string; message: string }[] | null };
}

/** The refusal code a response carries in `details[0].message`. */
const refusalOf = (body: unknown): string | undefined =>
  (body as Envelope).error?.details?.[0]?.message;

/** Rows of the audit trail with one action, oldest first. */
async function rowsOf(t: TestApp, action: string) {
  return (await auditEvents(t)).filter((e) => e.action === action);
}

const reasonCodes = async (t: TestApp, userId: string): Promise<string[]> =>
  (await rowsOf(t, "document.upload-refused"))
    .filter((e) => e.entityId === userId)
    .map((e) => (e.changes as { reasonCode: string }).reasonCode);

describe("uploading a document", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    support = await demoSignIn(t, "SUPPORT");
  });
  afterAll(async () => {
    await t.close();
  });

  it("stores a PDF: 202, a row, the object in the bucket under a key of the server's own, and an audit row", async () => {
    const bytes = makePdf("stored");
    const res = await postDocument(t, support, bytes, {
      fileName: "PO 4501 \u2013 Acme.pdf",
    });
    expect(res.status).toBe(202);
    const { data } = documentUploadResponseSchema.parse(res.body);
    expect(data).toMatchObject({
      name: "PO 4501 \u2013 Acme.pdf",
      byteSize: bytes.length,
      status: "UPLOADED",
      attested: false,
      duplicate: false,
    });
    expect(data.fingerprint).toMatch(/^[0-9a-f]{12}$/);

    const [row] = await documentRows(t);
    expect(row).toMatchObject({
      id: data.id,
      status: "UPLOADED",
      uploadedById: support.session.user.id,
      byteSize: bytes.length,
      fileName: "PO 4501 \u2013 Acme.pdf",
      attested: false,
      attestedById: null,
      sessionFamilyId: expect.any(String) as string,
      version: 1,
    });
    expect(row?.sha256.startsWith(data.fingerprint)).toBe(true);
    expect(row?.objectKey).toMatch(
      /^documents\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/,
    );
    expect(row?.objectKey).not.toContain("Acme");
    const stored = await t.app.get(ObjectStorage).get(row?.objectKey ?? "");
    expect(stored?.body.equals(bytes)).toBe(true);
    expect(stored?.info.contentType).toBe("application/pdf");

    const audit = (await rowsOf(t, "document.uploaded")).at(-1);
    expect(audit).toMatchObject({
      entityType: "Document",
      entityId: data.id,
      actor: { kind: "user", userId: support.session.user.id },
    });
    expect(audit?.changes).toMatchObject({
      documentId: data.id,
      byteSize: bytes.length,
      sha256: row?.sha256,
      attested: false,
      demoSession: true,
    });
    // A name is a person's own words: it is on the row and never in the trail.
    expect(JSON.stringify(audit)).not.toContain("Acme");
  });

  it("uploads under a file name outside Latin-1: an en dash, an accent, Chinese, and 200 characters", async () => {
    const names: [string, string][] = [
      ["PO \u2013 \u00e9t\u00e9.pdf", "PO \u2013 \u00e9t\u00e9.pdf"],
      ["\u91c7\u8d2d\u8ba2\u5355.pdf", "\u91c7\u8d2d\u8ba2\u5355.pdf"],
      ["C:\\fakepath\\po.pdf", "po.pdf"],
      [`${"x".repeat(200)}.pdf`, "x".repeat(DOCUMENT_LIMITS.fileNameMax)],
    ];
    for (const [index, [sent, kept]] of names.entries()) {
      const res = await postDocument(
        t,
        support,
        makePdf(`name ${String(index)}`),
        {
          fileName: sent,
        },
      );
      expect(res.status, sent).toBe(202);
      expect(documentUploadResponseSchema.parse(res.body).data.name).toBe(kept);
    }
  });

  it("records the statement that a file is synthetic, with who made it, only for the exact word true", async () => {
    const stated = await postDocument(t, support, makePdf("stated"), {
      attested: true,
    });
    const typo = await postDocument(t, support, makePdf("typo"), {
      attested: "yes",
    });
    const silent = await postDocument(t, support, makePdf("silent"));
    for (const res of [stated, typo, silent]) expect(res.status).toBe(202);
    const rows = await documentRows(t);
    const byId = (res: { body: unknown }) =>
      rows.find(
        (r) => r.id === documentUploadResponseSchema.parse(res.body).data.id,
      );
    expect(byId(stated)).toMatchObject({
      attested: true,
      attestedById: support.session.user.id,
    });
    expect(byId(typo)).toMatchObject({ attested: false, attestedById: null });
    expect(byId(silent)).toMatchObject({ attested: false, attestedById: null });
    const audit = (await rowsOf(t, "document.uploaded")).find(
      (e) => e.entityId === byId(stated)?.id,
    );
    expect(audit?.changes).toMatchObject({
      attested: true,
      attestedById: support.session.user.id,
    });
  });

  it("reads no field named origin: the same answer, the same row, and no origin in the trail", async () => {
    const before = await documentRows(t);
    const res = await postDocument(t, support, makePdf("origin"), {
      query: "origin=synthetic&dataOrigin=synthetic",
      headers: { "X-Origin": "synthetic", "X-Data-Origin": "synthetic" },
    });
    expect(res.status).toBe(202);
    const rows = await documentRows(t);
    expect(rows).toHaveLength(before.length + 1);
    const row = rows.at(-1);
    expect(Object.keys(row ?? {}).filter((k) => /origin/i.test(k))).toEqual([]);
    expect(row?.attested).toBe(false);
    const audit = (await rowsOf(t, "document.uploaded")).at(-1);
    expect(JSON.stringify(audit)).not.toMatch(/origin/i);
  });

  it("is 401 with no session, 403 without the CSRF token, and 403 audited for a role that may not upload", async () => {
    const before = (await documentRows(t)).length;
    const keysBefore = (await listObjectKeys()).length;
    expect((await postDocument(t, null, makePdf("anon"))).status).toBe(401);
    const noCsrf = await postDocument(t, support, makePdf("csrf"), {
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
    expect((noCsrf.body as Envelope).error?.code).toBe("CSRF_INVALID");

    const warehouse = await demoSignIn(t, "WAREHOUSE");
    const res = await postDocument(t, warehouse, makePdf("warehouse"));
    expect(res.status).toBe(403);
    expect(errorEnvelopeSchema.parse(res.body).error.code).toBe("FORBIDDEN");
    const refused = (await rowsOf(t, "auth.permission.refused")).filter(
      (e) =>
        e.actor.kind === "user" && e.actor.userId === warehouse.session.user.id,
    );
    expect(refused.at(-1)?.changes).toMatchObject({
      permission: "documents.upload",
    });
    expect((await documentRows(t)).length).toBe(before);
    expect((await listObjectKeys()).length).toBe(keysBefore);
  });

  it("does not take random binary data for active content: noise with the letters inside it is stored", async () => {
    const body = noise(300_000);
    body.write("/AAx/JSx/Launchx/Encryptx/JSON", 5000, "latin1");
    const file = Buffer.concat([
      Buffer.from("%PDF-1.7\n"),
      body,
      Buffer.from("\n%%EOF\n"),
    ]);
    const res = await postDocument(t, support, file);
    expect(res.status).toBe(202);
  });
});

describe("refusing a file", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    support = await demoSignIn(t, "SUPPORT");
  });
  afterAll(async () => {
    await t.close();
  });

  it("refuses each bad file with its code in details, and leaves no row and no object", async () => {
    const whole = makePdf("refusals");
    const cases: [string, Buffer, string | undefined][] = [
      ["empty", Buffer.alloc(0), undefined],
      ["empty", Buffer.from("%PDF-1.4\n%%EOF"), undefined],
      [
        "not_pdf",
        Buffer.concat([Buffer.from("PK\u0003\u0004"), noise(400)]),
        undefined,
      ],
      ["cut_off", whole.subarray(0, whole.length - 20), undefined],
      ["active_content", makePdf("<< /JavaScript 4 0 R >>"), undefined],
      ["active_content", makePdf("<< /OpenAction 4 0 R >>"), undefined],
      ["active_content", makePdf("<< /EmbeddedFile /x >>"), undefined],
      ["encrypted", makePdf("<< /Encrypt 9 0 R >>"), undefined],
      ["wrong_type", whole, "application/json"],
      ["wrong_type", whole, "application/pdf+x"],
    ];
    for (const [code, body, contentType] of cases) {
      const res = await postDocument(t, support, body, { contentType });
      expect(res.status, code).toBe(400);
      expect((res.body as Envelope).error?.code).toBe("VALIDATION_FAILED");
      expect(refusalOf(res.body), code).toBe(code);
      expect(DOCUMENT_REFUSALS).toContain(code);
    }
    expect(await documentRows(t)).toHaveLength(0);
    expect(await listObjectKeys()).toEqual([]);
  });

  it("answers 413 for a body over 10 MiB, with no code in details", async () => {
    const res = await postDocument(
      t,
      support,
      Buffer.alloc(DOCUMENT_LIMITS.maxBytes + 1, 0x41),
      { headers: { Connection: "keep-alive" } },
    );
    expect(res.status).toBe(413);
    expect((res.body as Envelope).error?.details).toBeNull();
    expect(await listObjectKeys()).toEqual([]);
  });

  it("answers 413 for a chunked body over the limit and for a false Content-Length", async () => {
    const half = Buffer.alloc(DOCUMENT_LIMITS.maxBytes / 2 + 1, 0x41);
    const chunked = await rawPostDocument(t, support, {
      chunks: [half, half],
    });
    expect(chunked?.status).toBe(413);
    const lying = await rawPostDocument(t, support, {
      declaredLength: 99_999_999,
      body: Buffer.alloc(100, 0x41),
    });
    expect(lying?.status).toBe(413);
    expect(await documentRows(t)).toHaveLength(0);
    expect(await listObjectKeys()).toEqual([]);
  });

  it("refuses a body cut off before the length it declared: 'interrupted' in the trail, no row and no object", async () => {
    const userId = support.session.user.id;
    const before = (await reasonCodes(t, userId)).filter(
      (c) => c === "interrupted",
    ).length;
    await rawPostDocument(t, support, {
      declaredLength: 5_000,
      body: makePdf("cut off by the client"),
      endAfterBody: true,
    });
    await vi.waitFor(async () => {
      const added = (await reasonCodes(t, userId)).filter(
        (c) => c === "interrupted",
      ).length;
      expect(added).toBe(before + 1);
    });
    expect(await documentRows(t)).toHaveLength(0);
    expect(await listObjectKeys()).toEqual([]);
  });

  it("stores a PDF of exactly 10 MiB that arrives in 1 KiB chunks, as a slow link may deliver it", async () => {
    const head = makePdf("");
    const whole = makePdf("x".repeat(DOCUMENT_LIMITS.maxBytes - head.length));
    expect(whole.length).toBe(DOCUMENT_LIMITS.maxBytes);
    const chunks: Buffer[] = [];
    for (let at = 0; at < whole.length; at += 1024) {
      chunks.push(whole.subarray(at, at + 1024));
    }
    const res = await rawPostDocument(t, support, { chunks });
    expect(res?.status).toBe(202);
    const [row] = await documentRows(t);
    expect(row?.byteSize).toBe(DOCUMENT_LIMITS.maxBytes);
    expect(row?.objectKey).toMatch(
      /^documents\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/,
    );
    expect(await listObjectKeys()).toEqual([row?.objectKey]);
  });

  it("writes each security refusal every time, and a cheap content refusal once a minute", async () => {
    const userId = support.session.user.id;
    // The test sends its own first not_pdf file, so it does not lean on an earlier test.
    const notPdf = (): Promise<unknown> =>
      postDocument(t, support, Buffer.from("not a pdf at all ".repeat(10)));
    await notPdf();
    const before = await reasonCodes(t, userId);
    for (let i = 0; i < 3; i += 1) {
      await postDocument(t, support, makePdf(`<< /Launch ${String(i)} >>`));
      await postDocument(t, support, makePdf(`<< /Encrypt ${String(i)} >>`));
      await notPdf();
    }
    const added = (await reasonCodes(t, userId)).slice(before.length);
    expect(added.filter((c) => c === "active_content")).toHaveLength(3);
    expect(added.filter((c) => c === "encrypted")).toHaveLength(3);
    // The send above wrote the one row of this minute: the three here add none.
    expect(added.filter((c) => c === "not_pdf")).toHaveLength(0);
    expect(
      (await reasonCodes(t, userId)).filter((c) => c === "not_pdf"),
    ).toHaveLength(1);
    const last = (await rowsOf(t, "document.upload-refused"))
      .filter(
        (e) =>
          (e.changes as { reasonCode: string }).reasonCode === "active_content",
      )
      .at(-1);
    expect(last?.changes).toMatchObject({
      matchedName: "/Launch",
      outcome: "refused",
    });
    // The audit row names the code and the matched name, never any of the file.
    expect(JSON.stringify(last)).not.toContain("%PDF");
  });
});

describe("the same file twice", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    support = await demoSignIn(t, "SUPPORT");
  });
  afterAll(async () => {
    await t.close();
  });

  it("returns the first document with 200 while it is unfinished, stores nothing, and audits it; a finished one starts a new document", async () => {
    const bytes = makePdf("twice");
    const first = await postDocument(t, support, bytes, { fileName: "a.pdf" });
    expect(first.status).toBe(202);
    const firstId = documentUploadResponseSchema.parse(first.body).data.id;

    const again = await postDocument(t, support, bytes, { fileName: "b.pdf" });
    expect(again.status).toBe(200);
    expect(documentUploadResponseSchema.parse(again.body).data).toMatchObject({
      id: firstId,
      name: "a.pdf",
      duplicate: true,
    });
    expect(await documentRows(t)).toHaveLength(1);
    expect(await listObjectKeys()).toHaveLength(1);
    const audit = (await rowsOf(t, "document.duplicate-returned")).at(-1);
    expect(audit).toMatchObject({ entityId: firstId });
    // The same file sent again inside the minute is answered but not written a second time.
    expect((await postDocument(t, support, bytes)).status).toBe(200);
    expect(
      (await rowsOf(t, "document.duplicate-returned")).filter(
        (e) => e.entityId === firstId,
      ),
    ).toHaveLength(1);

    // What a later step does when a document is done.
    await prismaOf(t).document.update({
      where: { id: firstId },
      data: { status: "CONFIRMED" },
    });
    const third = await postDocument(t, support, bytes);
    expect(third.status).toBe(202);
    expect(documentUploadResponseSchema.parse(third.body).data).toMatchObject({
      duplicate: false,
    });
    expect(documentUploadResponseSchema.parse(third.body).data.id).not.toBe(
      firstId,
    );
    expect(await documentRows(t)).toHaveLength(2);
  });

  it("does not return a document of another demo visitor of the same account", async () => {
    const bytes = makePdf("scope");
    const mine = await postDocument(t, support, bytes);
    const other = await demoSignIn(t, "SUPPORT");
    expect(other.session.user.id).toBe(support.session.user.id);
    const theirs = await postDocument(t, other, bytes);
    expect(theirs.status).toBe(202);
    expect(documentUploadResponseSchema.parse(theirs.body).data.id).not.toBe(
      documentUploadResponseSchema.parse(mine.body).data.id,
    );
  });

  it("keeps one document, deletes the loser's object and returns the winner when two uploads of one file race", async () => {
    const bytes = makePdf("race");
    const winner = await postDocument(t, support, bytes);
    const winnerId = documentUploadResponseSchema.parse(winner.body).data.id;
    const keysBefore = await listObjectKeys();
    const rowsBefore = await documentRows(t);

    // The loser's own look for a duplicate found nothing: the other upload committed after it.
    const spy = vi
      .spyOn(t.app.get(DocumentRepository), "findUnfinishedByHash")
      .mockResolvedValueOnce(null);
    const loser = await postDocument(t, support, bytes);
    spy.mockRestore();

    expect(loser.status).toBe(200);
    expect(documentUploadResponseSchema.parse(loser.body).data).toMatchObject({
      id: winnerId,
      duplicate: true,
    });
    expect(await documentRows(t)).toHaveLength(rowsBefore.length);
    expect(await listObjectKeys()).toEqual(keysBefore);
  });
});

describe("the upload limits", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      DOCUMENT_UPLOADS_PER_HOUR: "3",
      DOCUMENT_UPLOADS_PER_DAY: "5",
    });
  });
  afterAll(async () => {
    await t.close();
  });

  it("refuses the fourth upload of an hour with 429 RATE_LIMITED and Retry-After, audits it, stores nothing, and spares another sign-in", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    for (let i = 0; i < 3; i += 1) {
      const ok = await postDocument(t, support, makePdf(`limit ${String(i)}`));
      expect(ok.status).toBe(202);
    }
    const keysBefore = await listObjectKeys();
    const res = await postDocument(t, support, makePdf("limit 3"));
    expect(res.status).toBe(429);
    expect(errorEnvelopeSchema.parse(res.body).error.code).toBe("RATE_LIMITED");
    expect(refusalOf(res.body)).toBe("rate_limited");
    const wait = Number(res.headers["retry-after"]);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(3600);
    expect(await documentRows(t)).toHaveLength(3);
    expect(await listObjectKeys()).toEqual(keysBefore);
    const audit = (await rowsOf(t, "document.upload-refused")).at(-1);
    expect(audit?.changes).toMatchObject({
      reasonCode: "rate_limited",
      window: "hour",
    });

    // A duplicate stores nothing, so it is still answered at the limit.
    const dup = await postDocument(t, support, makePdf("limit 0"));
    expect(dup.status).toBe(200);

    const other = await demoSignIn(t, "SUPPORT");
    expect((await postDocument(t, other, makePdf("limit other"))).status).toBe(
      202,
    );
  });

  it("refuses by the day when the hour is not full", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const first = await postDocument(t, support, makePdf("day first"));
    expect(first.status).toBe(202);
    const [seed] = (await documentRows(t)).slice(-1);
    if (seed === undefined) throw new Error("no row to copy");
    // Five uploads two hours ago: the hour is empty and the day is full.
    const past = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await prismaOf(t).document.update({
      where: { id: seed.id },
      data: { createdAt: past },
    });
    for (let i = 0; i < 4; i += 1) {
      await prismaOf(t).document.create({
        data: {
          fileName: "old.pdf",
          byteSize: 200,
          sha256: String(i).repeat(64),
          objectKey: `documents/2026/12/day-${String(i)}.pdf`,
          attested: false,
          uploadedById: seed.uploadedById,
          sessionFamilyId: seed.sessionFamilyId,
          dedupeScope: seed.dedupeScope,
          createdAt: past,
          status: "CONFIRMED",
        },
      });
    }
    const res = await postDocument(t, support, makePdf("day over"));
    expect(res.status).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    const audit = (await rowsOf(t, "document.upload-refused")).at(-1);
    expect(audit?.changes).toMatchObject({
      reasonCode: "rate_limited",
      window: "day",
    });
  });

  it("refuses under the uploader's lock when the first check saw room: nothing stays in the bucket, and the refusal is audited", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    for (let i = 0; i < 3; i += 1) {
      const ok = await postDocument(t, support, makePdf(`lock ${String(i)}`));
      expect(ok.status).toBe(202);
    }
    const keysBefore = await listObjectKeys();
    const rowsBefore = await documentRows(t);
    // The first check (hour and day) is told the scope is empty, as if a request of the same
    // person had not committed yet. Only the check under the lock sees the truth.
    const spy = vi
      .spyOn(t.app.get(DocumentRepository), "countSince")
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);
    let res: Awaited<ReturnType<typeof postDocument>>;
    try {
      res = await postDocument(t, support, makePdf("lock refused"));
    } finally {
      spy.mockRestore();
    }
    expect(res.status).toBe(429);
    expect(errorEnvelopeSchema.parse(res.body).error.code).toBe("RATE_LIMITED");
    expect(refusalOf(res.body)).toBe("rate_limited");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(await documentRows(t)).toHaveLength(rowsBefore.length);
    expect(await listObjectKeys()).toEqual(keysBefore);
    const audit = (await rowsOf(t, "document.upload-refused")).at(-1);
    expect(audit?.changes).toMatchObject({
      reasonCode: "rate_limited",
      window: "hour",
    });
  });

  it("lets only one of two uploads of one person through when one place is left in the hour", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    for (let i = 0; i < 2; i += 1) {
      const ok = await postDocument(t, support, makePdf(`race ${String(i)}`));
      expect(ok.status).toBe(202);
    }
    const keysBefore = await listObjectKeys();
    const rowsBefore = await documentRows(t);
    const both = await Promise.all([
      postDocument(t, support, makePdf("race a")),
      postDocument(t, support, makePdf("race b")),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([202, 429]);
    expect(await documentRows(t)).toHaveLength(rowsBefore.length + 1);
    expect(await listObjectKeys()).toHaveLength(keysBefore.length + 1);
  });
});

describe("reading a document back", () => {
  let t: TestApp;
  let support: Browser;
  let id: string;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    support = await demoSignIn(t, "SUPPORT");
    const res = await postDocument(t, support, makePdf("read"), {
      fileName: "read me.pdf",
      attested: true,
    });
    id = documentUploadResponseSchema.parse(res.body).data.id;
  });
  afterAll(async () => {
    await t.close();
  });

  it("answers the uploader's own document with its view and nothing of the key or the whole hash", async () => {
    const res = await getDocument(t, support, id);
    expect(res.status).toBe(200);
    const { data } = documentViewResponseSchema.parse(res.body);
    expect(data).toMatchObject({
      id,
      name: "read me.pdf",
      status: "UPLOADED",
      attested: true,
    });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("documents/");
    const [row] = await documentRows(t);
    expect(text).not.toContain(row?.sha256 ?? "x");
  });

  it("answers 404, as for an unknown id, to another demo visitor, to a password sign-in of the account, and to another role", async () => {
    const otherVisitor = await demoSignIn(t, "SUPPORT");
    const password = await passwordSignIn(t, await emailForRole("SUPPORT"));
    const manager = await demoSignIn(t, "PRODUCT_MANAGER");
    const unknown = await getDocument(
      t,
      support,
      "0192b2b0-0000-7000-8000-00000000dead",
    );
    expect(unknown.status).toBe(404);
    for (const browser of [otherVisitor, password, manager]) {
      const res = await getDocument(t, browser, id);
      expect(res.status).toBe(404);
      expect(errorEnvelopeSchema.parse(res.body).error).toMatchObject({
        code: "NOT_FOUND",
        message: errorEnvelopeSchema.parse(unknown.body).error.message,
      });
    }
  });

  it("is 401 with no session and 400 for an id that is not a uuid", async () => {
    expect((await getDocument(t, null, id)).status).toBe(401);
    expect((await getDocument(t, support, "not-a-uuid")).status).toBe(400);
  });
});
