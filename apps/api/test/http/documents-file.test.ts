import { createHash } from "node:crypto";
import {
  DOCUMENT_STATUSES,
  errorEnvelopeSchema,
  type DocumentStatus,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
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
  getDocumentFile,
  makePdf,
  postDocument,
  prismaOf,
  rawHeaderValues,
} from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const COUNTS = {
  pageCount: 1,
  segmentCount: 2,
  charCount: 30,
  hiddenCount: 0,
};

const rowsOf = async (t: TestApp, action: string) =>
  (await auditEvents(t)).filter((e) => e.action === action);

const headersOf = (res: { headers: Record<string, unknown> }, name: string) =>
  String(res.headers[name.toLowerCase()]);

describe("the stored file of a document, for drawing", () => {
  let t: TestApp;
  let support: Browser;
  let counter = 0;

  beforeAll(async () => {
    await resetTestData();
    // An upload limit these many files cannot reach.
    t = await createTestApp({
      DOCUMENT_UPLOADS_PER_HOUR: "500",
      DOCUMENT_UPLOADS_PER_DAY: "5000",
    });
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  /** Uploads a file, then puts the row in a status and with the counts the reader would have left. */
  async function stored(
    options: {
      browser?: Browser;
      status?: DocumentStatus;
      fileName?: string;
      counts?: boolean;
    } = {},
  ) {
    counter += 1;
    const bytes = makePdf(`file-route-${String(counter)}`);
    const res = await postDocument(t, options.browser ?? support, bytes, {
      ...(options.fileName === undefined ? {} : { fileName: options.fileName }),
    });
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    await prismaOf(t).document.update({
      where: { id },
      data: {
        status: options.status ?? "READ",
        ...(options.counts === false ? {} : COUNTS),
      },
    });
    return { id, bytes };
  }

  it("sends the uploaded bytes to the uploader of a read document, with every fixed header", async () => {
    const { id, bytes } = await stored();
    const res = await getDocumentFile(t, support, id);
    expect(res.status).toBe(200);
    expect((res.body as Buffer).equals(bytes)).toBe(true);
    expect(headersOf(res, "content-type")).toBe("application/pdf");
    // Node sets the length of a body sent whole by itself, so this holds without the
    // route's own line too. It catches a malformed value there; a short one also cuts
    // the body, which the check above catches first.
    expect(headersOf(res, "content-length")).toBe(String(bytes.length));
    // helmet sends nosniff too, so this holds through helmet. The route's own line is
    // there in case helmet's options change, and no test can tell the two apart.
    expect(headersOf(res, "x-content-type-options")).toBe("nosniff");
    expect(headersOf(res, "cache-control")).toBe("private, no-store");
    expect(headersOf(res, "content-disposition")).toBe(
      'attachment; filename="document.pdf"',
    );
    expect(headersOf(res, "cross-origin-resource-policy")).toBe("same-origin");
    // No validator at all: send() would have added an ETag and answered 304.
    expect(res.headers.etag).toBeUndefined();
    expect(res.headers["last-modified"]).toBeUndefined();
  });

  it("keeps helmet's policy whole and adds sandbox as a second header", async () => {
    const { id } = await stored();
    const res = await getDocumentFile(t, support, id);
    const policies = rawHeaderValues(res, "content-security-policy");
    expect(policies).toHaveLength(2);
    expect(policies[0]).toContain("default-src 'none'");
    expect(policies[0]).toContain("frame-ancestors 'none'");
    expect(policies[1]).toBe("sandbox");
  });

  it("never puts the stored name in a header, whatever it holds", async () => {
    const { id } = await stored({
      fileName: 'a"; filename="evil.pdf\r\nX-Injected: 1\\..\\..\\etc\\passwd',
    });
    const res = await getDocumentFile(t, support, id);
    expect(res.status).toBe(200);
    expect(headersOf(res, "content-disposition")).toBe(
      'attachment; filename="document.pdf"',
    );
    expect(res.headers["x-injected"]).toBeUndefined();
    expect(
      JSON.stringify(rawHeaderValues(res, "content-disposition")),
    ).not.toContain("evil");
  });

  it("serves each status after reading, and no other, with no read of the object for the others", async () => {
    const served = new Set<DocumentStatus>([
      "READ",
      "CLASSIFYING",
      "EXTRACTING",
      "NEEDS_REVIEW",
      "CONFIRMED",
      // The pages are stored, so a person whose fields could not be read still sees their page.
      "UNSUPPORTED",
      "FAILED",
    ]);
    // A tombstone is not a status a row is set to by hand: the database holds it with its time and reason,
    // and the delete's own test shows it answers 404 (ADR 0090).
    for (const status of DOCUMENT_STATUSES.filter((s) => s !== "DELETED")) {
      const { id } = await stored({ status });
      const get = vi.spyOn(t.app.get(ObjectStorage), "get");
      const res = await getDocumentFile(t, support, id);
      expect(res.status, status).toBe(served.has(status) ? 200 : 409);
      if (!served.has(status)) {
        expect(get, status).not.toHaveBeenCalled();
      }
      get.mockRestore();
    }
  });

  it("answers 409 in the words of the pages route for a document that was not read", async () => {
    const { id } = await stored({ status: "UPLOADED", counts: false });
    const res = await getDocumentFile(t, support, id);
    expect(res.status).toBe(409);
    expect(errorEnvelopeSchema.parse(res.body).error).toMatchObject({
      code: "CONFLICT",
      message: "This document has not been read.",
    });
  });

  it("serves the page of a document that is too long or too long in lines to read, and still not one that is blocked or refused", async () => {
    for (const reasonCode of ["too_long", "too_many_lines"]) {
      const { id, bytes } = await stored({ status: "UNSUPPORTED" });
      await prismaOf(t).document.update({
        where: { id },
        data: { reasonCode },
      });
      const res = await getDocumentFile(t, support, id);
      expect(res.status, reasonCode).toBe(200);
      expect((res.body as Buffer).equals(bytes)).toBe(true);
    }
    for (const status of ["BLOCKED_BY_POLICY", "REFUSED"] as const) {
      const { id } = await stored({ status });
      expect((await getDocumentFile(t, support, id)).status, status).toBe(409);
    }
  });

  it("answers 409 for the two kinds of unsupported document with no pages, and for a blocked one", async () => {
    for (const reasonCode of ["no_text_layer", "not_attested"]) {
      const { id } = await stored({ status: "UNSUPPORTED", counts: false });
      await prismaOf(t).document.update({
        where: { id },
        data: { reasonCode },
      });
      expect((await getDocumentFile(t, support, id)).status, reasonCode).toBe(
        409,
      );
    }
    const blocked = await stored({ status: "BLOCKED_BY_POLICY" });
    expect((await getDocumentFile(t, support, blocked.id)).status).toBe(409);
  });

  it("answers 409 for a read document with no counts, whatever its status", async () => {
    const { id } = await stored({ counts: false });
    expect((await getDocumentFile(t, support, id)).status).toBe(409);
  });

  it("answers 409 for a read document whose stored copy was deleted", async () => {
    const { id } = await stored();
    await prismaOf(t).document.update({
      where: { id },
      data: { objectDeletedAt: new Date("2026-12-01T00:00:00Z") },
    });
    expect((await getDocumentFile(t, support, id)).status).toBe(409);
  });

  it("answers 404 with one body to another demo visitor, to a password sign-in of the account, to another role and for an unknown id", async () => {
    const { id } = await stored();
    const otherVisitor = await demoSignIn(t, "SUPPORT");
    const password = await passwordSignIn(t, await emailForRole("SUPPORT"));
    const manager = await demoSignIn(t, "PRODUCT_MANAGER");
    const bodies: unknown[] = [];
    for (const [browser, target] of [
      [otherVisitor, id],
      [password, id],
      [manager, id],
      [support, "0192b2b0-0000-7000-8000-00000000dead"],
    ] as const) {
      const res = await getDocumentFile(t, browser, target);
      expect(res.status).toBe(404);
      const { error } = errorEnvelopeSchema.parse(res.body);
      expect(error.code).toBe("NOT_FOUND");
      bodies.push({ code: error.code, message: error.message });
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
  });

  it("refuses a role that may not see prices with a 403 before any lookup, for an unknown id and another person's real id, and audits each call", async () => {
    const { id } = await stored();
    const before = (await rowsOf(t, "document.file-refused")).length;
    const find = vi.spyOn(t.app.get(DocumentRepository), "findById");
    let expected = before;
    for (const role of ["WAREHOUSE", "LOGISTICS"] as const) {
      const browser = await demoSignIn(t, role);
      for (const target of [id, "0192b2b0-0000-7000-8000-00000000dead"]) {
        for (let call = 0; call < 2; call += 1) {
          const res = await getDocumentFile(t, browser, target);
          expect(res.status, `${role} ${target}`).toBe(403);
          expect(errorEnvelopeSchema.parse(res.body).error.code).toBe(
            "FORBIDDEN",
          );
          expected += 1;
          expect(
            (await rowsOf(t, "document.file-refused")).length,
            "each refusal writes a row, the second one too",
          ).toBe(expected);
        }
      }
    }
    expect(find).not.toHaveBeenCalled();
    find.mockRestore();
    const rows = await rowsOf(t, "document.file-refused");
    const last = rows.at(-1);
    expect(last).toMatchObject({
      entityType: "Document",
      changes: {
        reasonCode: "price_masked",
        outcome: "refused",
        demoSession: true,
      },
    });
    expect(JSON.stringify(rows)).not.toContain(".pdf");
    expect(rows.some((row) => row.entityId === id)).toBe(true);
  });

  it("still sends the 403 and logs one line that names the event when the audit write fails", async () => {
    const { id } = await stored({ fileName: "secret-customer-po.pdf" });
    const warehouse = await demoSignIn(t, "WAREHOUSE");
    const record = vi
      .spyOn(t.app.get(AuditService), "record")
      .mockRejectedValue(new Error("the audit store is down"));
    const lines = t.logLines().length;
    const res = await getDocumentFile(t, warehouse, id, {
      "X-Request-Id": "trace-audit-down",
    });
    record.mockRestore();
    expect(res.status).toBe(403);
    const logged = t
      .logLines()
      .slice(lines)
      .filter((line) => JSON.stringify(line).includes("Could not audit"));
    expect(logged).toHaveLength(1);
    const text = JSON.stringify(logged[0]);
    expect(text).toContain("Could not audit a document event");
    expect(text).toContain("document.file-refused");
    expect(text).toContain("trace-audit-down");
    expect(text).not.toContain("secret-customer-po");
    expect(text).not.toContain("stack");
  });

  it("writes no audit row for a served file, a 404 or a 409", async () => {
    const before = (await auditEvents(t)).length;
    const read = await stored();
    const unread = await stored({ status: "UPLOADED", counts: false });
    const afterUpload = (await auditEvents(t)).length;
    await getDocumentFile(t, support, read.id);
    await getDocumentFile(t, support, unread.id);
    await getDocumentFile(t, support, "0192b2b0-0000-7000-8000-00000000dead");
    expect((await auditEvents(t)).length).toBe(afterUpload);
    expect(afterUpload).toBeGreaterThan(before);
  });

  it("answers 404 and logs one error line, with no stack, key or name, when the stored object is gone", async () => {
    const { id } = await stored({ fileName: "secret-customer-po.pdf" });
    const [row] = (await documentRows(t)).filter((r) => r.id === id);
    await t.app.get(ObjectStorage).delete(row?.objectKey ?? "");
    const lines = t.logLines().length;
    const res = await getDocumentFile(t, support, id, {
      "X-Request-Id": "trace-missing-file",
    });
    expect(res.status).toBe(404);
    const logged = t
      .logLines()
      .slice(lines)
      .filter((line) => JSON.stringify(line).includes("MissingDocumentObject"));
    expect(logged).toHaveLength(1);
    const text = JSON.stringify(logged[0]);
    expect(text).toContain("trace-missing-file");
    expect(text).toContain(id);
    expect(text).not.toContain(row?.objectKey ?? "unreachable");
    expect(text).not.toContain("secret-customer-po");
    expect(text).not.toContain("stack");
  });

  it("answers 404 and logs one error line when the stored bytes no longer match the SHA-256, and sends none of them", async () => {
    const { id } = await stored({ fileName: "secret-customer-po.pdf" });
    const [row] = (await documentRows(t)).filter((r) => r.id === id);
    await t.app
      .get(ObjectStorage)
      .put(row?.objectKey ?? "", makePdf("tampered"), {
        contentType: "application/pdf",
      });
    const lines = t.logLines().length;
    const res = await getDocumentFile(t, support, id, {
      "X-Request-Id": "trace-changed-file",
    });
    expect(res.status).toBe(404);
    expect(Buffer.isBuffer(res.body)).toBe(false);
    const logged = t
      .logLines()
      .slice(lines)
      .filter((line) => JSON.stringify(line).includes("DocumentObjectChanged"));
    expect(logged).toHaveLength(1);
    const text = JSON.stringify(logged[0]);
    expect(text).toContain("trace-changed-file");
    expect(text).not.toContain(row?.objectKey ?? "unreachable");
    expect(text).not.toContain("secret-customer-po");
    expect(text).not.toContain("stack");
    expect(
      createHash("sha256").update(makePdf("tampered")).digest("hex"),
    ).not.toBe(row?.sha256);
  });

  it("answers 401 to nobody signed in, and the guard refuses System admin, which has no documents.read, with an audited refusal", async () => {
    const { id } = await stored();
    expect((await getDocumentFile(t, null, id)).status).toBe(401);
    const admin = await demoSignIn(t, "SYSTEM_ADMIN");
    const before = (await auditEvents(t)).length;
    const res = await getDocumentFile(t, admin, id);
    expect(res.status).toBe(403);
    const events = await auditEvents(t);
    expect(events.length).toBe(before + 1);
    const event = events.at(-1);
    expect(event?.action).toBe("auth.permission.refused");
    expect(event?.changes).toMatchObject({ permission: "documents.read" });
    expect(event?.entityId).toContain("/documents/");
  });
});
