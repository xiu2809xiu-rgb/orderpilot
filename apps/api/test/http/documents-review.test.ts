import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DOCUMENT_FIELD_KINDS,
  documentConfirmPath,
  documentConfirmationResponseSchema,
  documentFieldDecisionResponseSchema,
  documentFieldReviewPath,
  documentFieldsPath,
  documentFieldsResponseSchema,
  documentLineDecisionResponseSchema,
  documentLineReviewPath,
  documentReopenPath,
  documentTypePath,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  type DocumentFoundField,
  type DocumentStatus,
  type DocumentValueKind,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentRepository } from "../../src/modules/documents/document.repository.js";
import {
  auditEvents,
  call,
  demoSignIn,
  emailForRole,
  passwordSignIn,
} from "../support/auth.js";
import type { Browser } from "../support/auth.js";
import { getDocument, postDocument, prismaOf } from "../support/documents.js";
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
const NO_SUCH = "0198f2c8-0000-7000-8000-000000000000";
/** What is typed in the tests below: it must never come back in an answer, an audit row or a log line. */
const TYPED = "TYPED-ZZ-7731";
const FILE_NAME = "private-customer-name-4412.pdf";
/** A user id for a column that has no relation. */
const SOME_USER = "0198f2c8-0000-7000-8000-0000000000aa";
/** Written as a code, never as a character in this file: an editor or a tool may drop an unseen one. */
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

const demoPdf = (name: string): Buffer =>
  readFileSync(
    resolve(import.meta.dirname, "../../../web/public/demo-documents", name),
  );

function valuesOf(name: string): string[] {
  const truth = JSON.parse(
    readFileSync(
      resolve(
        import.meta.dirname,
        "../../../web/public/demo-documents",
        name.replace(/\.pdf$/, ".json"),
      ),
      "utf8",
    ),
  ) as { fields: { value: string | null; text: string | null }[] };
  return truth.fields.flatMap((f) =>
    [f.value, f.text].filter((v): v is string => v !== null && v.length >= 8),
  );
}

/** A value of each kind that is accepted: what a person types for a field that has none. */
const TYPED_BY_KIND: Readonly<Record<DocumentValueKind, string>> = {
  text: "Typed text",
  address: "1 Test Road, Testport",
  date: "2026-03-05",
  money: "10.00",
  quantity: "5",
  currency: "USD",
};

/** The calls and helpers of one running app. */
function harness(t: () => TestApp) {
  const getFields = (b: Browser | null, id: string) =>
    call(t(), b, "get", documentFieldsPath(id));
  const putField = (
    b: Browser | null,
    id: string,
    fieldId: string,
    body: object,
  ) =>
    call(t(), b, "put", documentFieldReviewPath(id, fieldId), {
      csrf: true,
      body,
    });
  const putLine = (b: Browser | null, id: string, line: number, body: object) =>
    call(t(), b, "put", documentLineReviewPath(id, line), {
      csrf: true,
      body,
    });
  const postConfirm = (
    b: Browser | null,
    id: string,
    documentVersion: number,
  ) =>
    call(t(), b, "post", documentConfirmPath(id), {
      csrf: true,
      body: { documentVersion },
    });
  const postReopen = (b: Browser | null, id: string, documentVersion: number) =>
    call(t(), b, "post", documentReopenPath(id), {
      csrf: true,
      body: { documentVersion },
    });

  const putType = (b: Browser | null, id: string, body: object) =>
    call(t(), b, "put", documentTypePath(id), { csrf: true, body });

  const rowsOf = async (action: string) =>
    (await auditEvents(t())).filter((e) => e.action === action);

  async function waitFor(b: Browser, id: string, statuses: DocumentStatus[]) {
    return vi.waitFor(
      async () => {
        const res = await getDocument(t(), b, id);
        expect(res.status).toBe(200);
        const current = documentViewResponseSchema.parse(res.body).data;
        expect(statuses).toContain(current.status);
        return current;
      },
      { timeout: 25_000, interval: 150 },
    );
  }

  /** A new visitor with a PO read and waiting for review. */
  async function fresh(file = PO, role: Role = "SUPPORT") {
    const browser = await demoSignIn(t(), role);
    const res = await postDocument(t(), browser, demoPdf(file), {
      attested: true,
      fileName: FILE_NAME,
    });
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    await waitFor(browser, id, ["NEEDS_REVIEW"]);
    return { browser, id };
  }

  async function fieldsOf(b: Browser, id: string) {
    const res = await getFields(b, id);
    expect(res.status).toBe(200);
    return documentFieldsResponseSchema.parse(res.body).data;
  }

  const needsPerson = (f: DocumentFoundField) =>
    f.review.status === "PENDING" &&
    (f.uncertain || f.required || f.review.mustBeTyped || f.value === null);

  /** Decides every field that needs a person: confirms it, or types a value when it cannot be confirmed. */
  async function decideWhatNeedsAPerson(
    b: Browser,
    id: string,
    except: number[] = [],
  ) {
    const data = await fieldsOf(b, id);
    for (const f of data.fields.filter(needsPerson)) {
      if (f.lineIndex !== null && except.includes(f.lineIndex)) continue;
      const confirmable = f.value !== null && !f.review.mustBeTyped;
      const res = await putField(
        b,
        id,
        f.id,
        confirmable
          ? { action: "confirm", fieldVersion: f.review.fieldVersion }
          : {
              action: "correct",
              fieldVersion: f.review.fieldVersion,
              value: TYPED_BY_KIND[DOCUMENT_FIELD_KINDS[f.key]],
            },
      );
      expect(res.status, `${f.id}: ${JSON.stringify(res.body)}`).toBe(200);
    }
    await decideTypeIfLeft(b, id);
    return fieldsOf(b, id);
  }

  /** Decides the type of a document whose type is still a draft (A-1): confirms it, or chooses it when it cannot be confirmed. */
  async function decideTypeIfLeft(b: Browser, id: string) {
    const data = await fieldsOf(b, id);
    const type = data.classification;
    if (type?.decision !== null) return;
    const res = await putType(
      b,
      id,
      type.mustBeChosen
        ? {
            action: "change",
            type: type.type,
            documentVersion: data.documentVersion,
          }
        : { action: "confirm", documentVersion: data.documentVersion },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }

  const codeOf = (res: { body: unknown }): string | undefined =>
    errorEnvelopeSchema.parse(res.body).error.details?.[0]?.message;

  const fieldRow = (id: string, fieldId: string) =>
    prismaOf(t()).documentField.findFirstOrThrow({
      where: { fieldId, extraction: { documentId: id } },
    });

  return {
    getFields,
    putField,
    putLine,
    postConfirm,
    postReopen,
    putType,
    rowsOf,
    fresh,
    fieldsOf,
    needsPerson,
    decideWhatNeedsAPerson,
    decideTypeIfLeft,
    codeOf,
    fieldRow,
  };
}

describe("a person's decisions about the fields of a read document", () => {
  let t: TestApp;
  const h = harness(() => t);
  const {
    getFields,
    putField,
    putLine,
    postConfirm,
    postReopen,
    rowsOf,
    fresh,
    fieldsOf,
    needsPerson,
    decideWhatNeedsAPerson,
    decideTypeIfLeft,
    codeOf,
    fieldRow,
  } = h;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  // ---- a field: confirm, correct, reopen -----------------------------------------------

  it("confirms a field: it stands behind the read value, and the reader's answer is untouched", async () => {
    const { browser, id } = await fresh();
    const before = await fieldRow(id, "poNumber");
    const res = await putField(browser, id, "poNumber", {
      action: "confirm",
      fieldVersion: 1,
    });
    expect(res.status).toBe(200);
    const { data } = documentFieldDecisionResponseSchema.parse(res.body);
    expect(data.field.id).toBe("poNumber");
    expect(data.field.review).toMatchObject({
      status: "CONFIRMED",
      finalValue: data.field.value,
      fieldVersion: 2,
      mustBeTyped: false,
    });
    expect(data.field.review.reviewedAt).not.toBeNull();
    expect(data.documentVersion).toBeGreaterThan(1);

    const after = await fieldRow(id, "poNumber");
    expect(after).toMatchObject({
      value: before.value,
      printed: before.printed,
      claimed: before.claimed,
      evidence: before.evidence,
      reasons: before.reasons,
      reviewStatus: "CONFIRMED",
      finalValue: before.value,
    });
    expect(after.confidence.toString()).toBe(before.confidence.toString());
    expect(after.box).toEqual(before.box);
    expect(after.reviewedById).toBe(browser.session.user.id);
  });

  it("corrects a field: the typed value is stored as a read one is, and nothing the reader found changes or is raised", async () => {
    const { browser, id } = await fresh();
    const before = await fieldRow(id, "poDate");
    const res = await putField(browser, id, "poDate", {
      action: "correct",
      fieldVersion: 1,
      value: "6 Mar 2026",
    });
    expect(res.status).toBe(200);
    const { field } = documentFieldDecisionResponseSchema.parse(res.body).data;
    expect(field.review).toMatchObject({
      status: "CORRECTED",
      finalValue: "2026-03-06",
      fieldVersion: 2,
    });
    // The reader's own value and confidence are in the answer as they were read.
    expect(field.value).toBe(before.value);
    expect(field.confidence).toBe(before.confidence.toNumber());
    expect(field.reasons).toEqual(before.reasons);
    const after = await fieldRow(id, "poDate");
    expect(after.value).toBe(before.value);
    expect(after.printed).toBe(before.printed);
    expect(after.confidence.toString()).toBe(before.confidence.toString());
  });

  it("reopens a decided field: undecided again, with no final value, no person and no time", async () => {
    const { browser, id } = await fresh();
    await putField(browser, id, "poNumber", {
      action: "confirm",
      fieldVersion: 1,
    });
    const res = await putField(browser, id, "poNumber", {
      action: "reopen",
      fieldVersion: 2,
    });
    expect(res.status).toBe(200);
    const { field } = documentFieldDecisionResponseSchema.parse(res.body).data;
    expect(field.review).toMatchObject({
      status: "PENDING",
      finalValue: null,
      reviewedAt: null,
      fieldVersion: 3,
    });
    expect(await fieldRow(id, "poNumber")).toMatchObject({
      reviewStatus: "PENDING",
      finalValue: null,
      reviewedById: null,
      reviewedAt: null,
    });
  });

  it("answers a reopen of a field nobody decided with 200 and writes nothing: no new version, no audit row", async () => {
    const { browser, id } = await fresh();
    const before = await fieldRow(id, "poNumber");
    const res = await putField(browser, id, "poNumber", {
      action: "reopen",
      fieldVersion: 1,
    });
    expect(res.status).toBe(200);
    expect(await fieldRow(id, "poNumber")).toEqual(before);
    expect(
      (await rowsOf("document.field-reopened")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(0);
  });

  it("answers a wrong version with 409 stale and writes nothing but, at most, its refusal row", async () => {
    const { browser, id } = await fresh();
    const before = await fieldRow(id, "poNumber");
    const version = (
      await prismaOf(t).document.findUniqueOrThrow({ where: { id } })
    ).version;
    const audits = (await auditEvents(t)).length;
    for (const fieldVersion of [2, 7]) {
      const res = await putField(browser, id, "poNumber", {
        action: "confirm",
        fieldVersion,
      });
      expect(res.status).toBe(409);
      expect(errorEnvelopeSchema.parse(res.body).error.details).toEqual([
        { path: "fieldVersion", message: "stale" },
      ]);
      // A 409 carries no review block: the page refetches.
      expect(JSON.stringify(res.body)).not.toContain("finalValue");
    }
    expect(await fieldRow(id, "poNumber")).toEqual(before);
    expect(
      (await prismaOf(t).document.findUniqueOrThrow({ where: { id } })).version,
    ).toBe(version);
    // The refusal is sampled (one a minute for a person), so it is one row or none: never a change.
    const added = (await auditEvents(t)).slice(audits);
    expect(added.length).toBeLessThanOrEqual(1);
    expect(added.every((e) => e.action === "document.review-refused")).toBe(
      true,
    );
  });

  it("answers the same decision twice with 200 and one audit row", async () => {
    const { browser, id } = await fresh();
    const first = await putField(browser, id, "poNumber", {
      action: "confirm",
      fieldVersion: 1,
    });
    const second = await putField(browser, id, "poNumber", {
      action: "confirm",
      fieldVersion: 1,
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(
      (await rowsOf("document.field-confirmed")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(1);

    const correct = { action: "correct", fieldVersion: 1, value: "7 Mar 2026" };
    expect((await putField(browser, id, "poDate", correct)).status).toBe(200);
    expect((await putField(browser, id, "poDate", correct)).status).toBe(200);
    expect(
      (await rowsOf("document.field-corrected")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(1);
    // Another value at the old version is stale, not a repeat.
    expect(
      (
        await putField(browser, id, "poDate", {
          ...correct,
          value: "8 Mar 2026",
        })
      ).status,
    ).toBe(409);
  });

  // ---- values refused ---------------------------------------------------------------------

  it.each([
    ["poNumber", "", "blank"],
    ["poNumber", "x".repeat(301), "too_long"],
    ["poNumber", "PO\n1", "line_break"],
    ["poNumber", `PO${ZERO_WIDTH_SPACE}1`, "unseen_character"],
    ["poDate", "next week", "bad_format"],
    ["poDate", "03/04/2026", "date_ambiguous"],
    ["total", "1,234", "number_ambiguous"],
    ["currency", "$", "currency_ambiguous"],
  ])(
    "refuses %s typed as %j with 400 %s and writes nothing",
    async (fieldId, value, code) => {
      const { browser, id } = await fresh();
      const before = await fieldRow(id, fieldId);
      const res = await putField(browser, id, fieldId, {
        action: "correct",
        fieldVersion: 1,
        value,
      });
      expect(res.status).toBe(400);
      expect(errorEnvelopeSchema.parse(res.body).error.details).toEqual([
        { path: "value", message: code },
      ]);
      expect(await fieldRow(id, fieldId)).toEqual(before);
    },
  );

  it("never echoes a refused value in the answer, a log line or an audit row", async () => {
    const { browser, id } = await fresh();
    const lines = t.logLines().length;
    const res = await putField(browser, id, "poDate", {
      action: "correct",
      fieldVersion: 1,
      value: `${TYPED}/03/2026`,
    });
    expect(res.status).toBe(400);
    const stale = await putField(browser, id, "poNumber", {
      action: "correct",
      fieldVersion: 9,
      value: TYPED,
    });
    expect(stale.status).toBe(409);
    const hugeBody = await putField(browser, id, "poNumber", {
      action: "correct",
      fieldVersion: 1,
      value: TYPED.repeat(300),
    });
    expect(hugeBody.status).toBe(400);
    for (const text of [
      JSON.stringify(res.body),
      JSON.stringify(stale.body),
      JSON.stringify(hugeBody.body),
      JSON.stringify(t.logLines().slice(lines)),
      JSON.stringify(await auditEvents(t)),
    ]) {
      expect(text).not.toContain(TYPED);
    }
  });

  // ---- hidden and instruction-like text -----------------------------------------------------

  it("refuses to confirm a field read from hidden or instruction-like text, refuses the same text typed, and accepts a real retype", async () => {
    const { browser, id } = await fresh();
    await prismaOf(t).documentField.updateMany({
      where: { fieldId: "customerName", extraction: { documentId: id } },
      data: { reasons: ["hidden_text"] },
    });
    await prismaOf(t).documentField.updateMany({
      where: { fieldId: "buyerContact", extraction: { documentId: id } },
      data: { reasons: ["instruction_text"] },
    });
    const data = await fieldsOf(browser, id);
    for (const fieldId of ["customerName", "buyerContact"]) {
      const f = data.fields.find((x) => x.id === fieldId);
      expect(f?.review.mustBeTyped).toBe(true);
      const confirm = await putField(browser, id, fieldId, {
        action: "confirm",
        fieldVersion: 1,
      });
      expect(confirm.status).toBe(400);
      expect(codeOf(confirm)).toBe("must_be_typed");
      for (const same of [f?.value, f?.printed]) {
        const typed = await putField(browser, id, fieldId, {
          action: "correct",
          fieldVersion: 1,
          value: same,
        });
        expect(typed.status, String(same)).toBe(400);
        expect(codeOf(typed)).toBe("same_as_hidden_text");
        expect(JSON.stringify(typed.body)).not.toContain(String(same));
      }
      const real = await putField(browser, id, fieldId, {
        action: "correct",
        fieldVersion: 1,
        value: "What the page really says",
      });
      expect(real.status).toBe(200);
    }
    // The read value may be typed again on a field that was not hidden.
    const plain = data.fields.find((x) => x.id === "poNumber");
    expect(
      (
        await putField(browser, id, "poNumber", {
          action: "correct",
          fieldVersion: 1,
          value: plain?.value,
        })
      ).status,
    ).toBe(200);
  });

  it("refuses to confirm a field with no value, and accepts a value typed for it", async () => {
    const { browser, id } = await fresh();
    await prismaOf(t).documentField.updateMany({
      where: { fieldId: "incoterms", extraction: { documentId: id } },
      data: { value: null },
    });
    const confirm = await putField(browser, id, "incoterms", {
      action: "confirm",
      fieldVersion: 1,
    });
    expect(confirm.status).toBe(400);
    expect(codeOf(confirm)).toBe("nothing_to_confirm");
    expect(
      (
        await putField(browser, id, "incoterms", {
          action: "correct",
          fieldVersion: 1,
          value: "FOB Singapore",
        })
      ).status,
    ).toBe(200);
  });

  // ---- lines ------------------------------------------------------------------------------------

  it("drops a line and restores it, audited, and answers the line's state in the fields", async () => {
    const { browser, id } = await fresh();
    const v1 = (await fieldsOf(browser, id)).documentVersion;
    const dropped = await putLine(browser, id, 1, {
      action: "drop",
      documentVersion: v1,
    });
    expect(dropped.status).toBe(200);
    const answer = documentLineDecisionResponseSchema.parse(dropped.body).data;
    expect(answer).toMatchObject({
      lineIndex: 1,
      dropped: true,
      documentVersion: v1 + 1,
    });
    expect((await fieldsOf(browser, id)).lineStates).toEqual([
      { lineIndex: 0, dropped: false },
      { lineIndex: 1, dropped: true },
    ]);
    const restored = await putLine(browser, id, 1, {
      action: "restore",
      documentVersion: v1 + 1,
    });
    expect(
      documentLineDecisionResponseSchema.parse(restored.body).data.dropped,
    ).toBe(false);
    const rows = (await auditEvents(t)).filter(
      (e) => e.entityId === id && e.action.startsWith("document.line-"),
    );
    expect(rows.map((r) => r.action)).toEqual([
      "document.line-dropped",
      "document.line-restored",
    ]);
    expect(rows[0]?.changes).toMatchObject({ documentId: id, lineIndex: 1 });
  });

  it("answers a stale line decision with 409, an unknown line with 404, and a repeat with 200 and no second row", async () => {
    const { browser, id } = await fresh();
    const v = (await fieldsOf(browser, id)).documentVersion;
    expect(
      (
        await putLine(browser, id, 1, {
          action: "drop",
          documentVersion: v + 5,
        })
      ).status,
    ).toBe(409);
    expect(
      (await putLine(browser, id, 9, { action: "drop", documentVersion: v }))
        .status,
    ).toBe(404);
    expect(
      (await putLine(browser, id, 1, { action: "drop", documentVersion: v }))
        .status,
    ).toBe(200);
    expect(
      (await putLine(browser, id, 1, { action: "drop", documentVersion: v }))
        .status,
    ).toBe(200);
    expect(
      (await auditEvents(t)).filter(
        (e) => e.entityId === id && e.action === "document.line-dropped",
      ),
    ).toHaveLength(1);
  });

  it("answers a late duplicate of a line decision with 200 even when a field decision moved the version in between", async () => {
    const { browser, id } = await fresh();
    const v = (await fieldsOf(browser, id)).documentVersion;
    const drop = { action: "drop", documentVersion: v } as const;
    expect((await putLine(browser, id, 1, drop)).status).toBe(200);
    await putField(browser, id, "poNumber", {
      action: "confirm",
      fieldVersion: 1,
    });
    expect((await putLine(browser, id, 1, drop)).status).toBe(200);
    expect(
      (await auditEvents(t)).filter(
        (e) => e.entityId === id && e.action === "document.line-dropped",
      ),
    ).toHaveLength(1);
  });

  // ---- the document: confirm and reopen ----------------------------------------------------------

  it("refuses to confirm while fields are left, naming ids only, then confirms and moves the clear rest as read with the count", async () => {
    const { browser, id } = await fresh();
    await decideTypeIfLeft(browser, id);
    const start = await fieldsOf(browser, id);
    const left = start.fields.filter(needsPerson).map((f) => f.id);
    expect(left.length).toBeGreaterThan(0);

    const refused = await postConfirm(browser, id, start.documentVersion);
    expect(refused.status).toBe(409);
    const details = errorEnvelopeSchema.parse(refused.body).error.details ?? [];
    expect(details.map((d) => d.path).sort()).toEqual([...left].sort());
    expect(new Set(details.map((d) => d.message))).toEqual(
      new Set(["fields_left"]),
    );
    for (const value of valuesOf(PO)) {
      expect(JSON.stringify(refused.body)).not.toContain(value);
    }
    expect((await fieldsOf(browser, id)).status).toBe("NEEDS_REVIEW");

    const decided = await decideWhatNeedsAPerson(browser, id);
    const clear = decided.fields.filter(
      (f) => f.review.status === "PENDING" && f.value !== null,
    );
    const ok = await postConfirm(browser, id, decided.documentVersion);
    expect(ok.status).toBe(200);
    const { data } = documentConfirmationResponseSchema.parse(ok.body);
    expect(data).toMatchObject({
      documentId: id,
      status: "CONFIRMED",
      documentVersion: decided.documentVersion + 1,
      confirmedById: browser.session.user.id,
      confirmedAsRead: clear.length,
    });
    expect(data.confirmedAt).not.toBeNull();

    const after = await fieldsOf(browser, id);
    expect(after.status).toBe("CONFIRMED");
    expect(after.confirmedById).toBe(browser.session.user.id);
    for (const f of after.fields) {
      expect(f.review.status, f.id).not.toBe("PENDING");
      expect(f.review.finalValue, f.id).not.toBeNull();
    }
    for (const f of clear) {
      const now = after.fields.find((x) => x.id === f.id);
      expect(now?.review).toMatchObject({
        status: "CONFIRMED",
        finalValue: f.value,
      });
    }
    const [row] = (await rowsOf("document.confirmed")).filter(
      (e) => e.entityId === id,
    );
    expect(row?.changes).toMatchObject({
      confirmedAsRead: clear.length,
      documentId: id,
      documentType: "CUSTOMER_PO",
      readAs: "CUSTOMER_PO",
    });
  });

  it("answers Confirm twice by the same person with 200 and writes one audit row", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id);
    const first = await postConfirm(browser, id, decided.documentVersion);
    const second = await postConfirm(browser, id, decided.documentVersion);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(
      documentConfirmationResponseSchema.parse(second.body).data,
    ).toMatchObject({
      status: "CONFIRMED",
      documentVersion: decided.documentVersion + 1,
    });
    expect(
      (await rowsOf("document.confirmed")).filter((e) => e.entityId === id),
    ).toHaveLength(1);
    // A stale document version on a confirmed document is not a repeat.
    expect(
      (await postConfirm(browser, id, decided.documentVersion - 1)).status,
    ).toBe(409);
  });

  it("answers a stale document version with 409 and leaves the document in review", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id);
    const res = await postConfirm(browser, id, decided.documentVersion - 1);
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("stale");
    expect((await fieldsOf(browser, id)).status).toBe("NEEDS_REVIEW");
  });

  it("lets a dropped line out of the required rule", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id, [1]);
    expect(
      (await postConfirm(browser, id, decided.documentVersion)).status,
    ).toBe(409);
    const dropped = await putLine(browser, id, 1, {
      action: "drop",
      documentVersion: decided.documentVersion,
    });
    expect(dropped.status).toBe(200);
    const v = documentLineDecisionResponseSchema.parse(dropped.body).data
      .documentVersion;
    expect((await postConfirm(browser, id, v)).status).toBe(200);
    // The fields of the dropped line were left undecided, not confirmed as read.
    const after = await fieldsOf(browser, id);
    expect(
      after.fields
        .filter((f) => f.lineIndex === 1)
        .some((f) => f.review.status !== "PENDING"),
    ).toBe(false);
  });

  it("refuses to confirm a document whose every line is dropped", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id);
    const a = await putLine(browser, id, 0, {
      action: "drop",
      documentVersion: decided.documentVersion,
    });
    const b = await putLine(browser, id, 1, {
      action: "drop",
      documentVersion: documentLineDecisionResponseSchema.parse(a.body).data
        .documentVersion,
    });
    const v = documentLineDecisionResponseSchema.parse(b.body).data
      .documentVersion;
    const res = await postConfirm(browser, id, v);
    expect(res.status).toBe(409);
    expect(errorEnvelopeSchema.parse(res.body).error.details).toEqual([
      { path: "lines", message: "fields_left" },
    ]);
  });

  it("refuses to confirm a document that says it is not a PO or holds two currencies, and shows the other warnings without blocking", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id);
    const warn = (warnings: string[]) =>
      prismaOf(t).documentExtraction.update({
        where: { documentId: id },
        data: { warnings },
      });
    for (const warning of ["not_a_po", "more_than_one_currency"]) {
      await warn([warning]);
      const res = await postConfirm(browser, id, decided.documentVersion);
      expect(res.status, warning).toBe(409);
      expect(codeOf(res)).toBe("warning_blocks_confirm");
    }
    await warn(["other", "lines_do_not_add_up"]);
    expect(
      (await postConfirm(browser, id, decided.documentVersion)).status,
    ).toBe(200);
  });

  it("reopens a confirmed document: back to review, nobody and no time on it, the decisions kept", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id);
    const confirmed = documentConfirmationResponseSchema.parse(
      (await postConfirm(browser, id, decided.documentVersion)).body,
    ).data;
    const res = await postReopen(browser, id, confirmed.documentVersion);
    expect(res.status).toBe(200);
    expect(
      documentConfirmationResponseSchema.parse(res.body).data,
    ).toMatchObject({
      status: "NEEDS_REVIEW",
      confirmedAt: null,
      confirmedById: null,
      documentVersion: confirmed.documentVersion + 1,
    });
    const after = await fieldsOf(browser, id);
    expect(after.confirmedAt).toBeNull();
    expect(after.fields.some((f) => f.review.status !== "PENDING")).toBe(true);
    expect(
      (await rowsOf("document.reopened")).filter((e) => e.entityId === id),
    ).toHaveLength(1);
    // A second reopen finds it in review.
    expect(
      (await postReopen(browser, id, confirmed.documentVersion + 1)).status,
    ).toBe(409);
  });

  it("answers 409 with the text of the upload's refusal when the same file was sent again while it rested on CONFIRMED", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id);
    const confirmed = documentConfirmationResponseSchema.parse(
      (await postConfirm(browser, id, decided.documentVersion)).body,
    ).data;
    // A finished document is outside the unique index, so the same file is a new document.
    const again = await postDocument(t, browser, demoPdf(PO), {
      attested: true,
    });
    expect(again.status).toBe(202);
    expect((again.body as { data: { id: string } }).data.id).not.toBe(id);

    const res = await postReopen(browser, id, confirmed.documentVersion);
    expect(res.status).toBe(409);
    const error = errorEnvelopeSchema.parse(res.body).error;
    expect(error.message).toBe(
      "The same file is already being read as another document.",
    );
    expect(error.details).toEqual([
      { path: "document", message: "already_stored" },
    ]);
    // Nothing moved: still CONFIRMED.
    expect((await fieldsOf(browser, id)).status).toBe("CONFIRMED");
  });

  it("answers 409 not_in_review for every write but reopen once the document is confirmed, and for a document that failed", async () => {
    const { browser, id } = await fresh();
    const decided = await decideWhatNeedsAPerson(browser, id);
    const confirmed = documentConfirmationResponseSchema.parse(
      (await postConfirm(browser, id, decided.documentVersion)).body,
    ).data;
    const before = await prismaOf(t).documentField.findMany({
      where: { extraction: { documentId: id } },
      orderBy: { fieldId: "asc" },
    });
    const calls = [
      await putField(browser, id, "poNumber", {
        action: "reopen",
        fieldVersion: 2,
      }),
      await putField(browser, id, "poNumber", {
        action: "correct",
        fieldVersion: 2,
        value: "AB-1",
      }),
      await putLine(browser, id, 1, {
        action: "drop",
        documentVersion: confirmed.documentVersion,
      }),
    ];
    for (const res of calls) {
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("not_in_review");
    }
    expect(
      await prismaOf(t).documentField.findMany({
        where: { extraction: { documentId: id } },
        orderBy: { fieldId: "asc" },
      }),
    ).toEqual(before);

    const other = await fresh();
    await prismaOf(t).document.update({
      where: { id: other.id },
      data: { status: "FAILED" },
    });
    const failed = await putField(other.browser, other.id, "poNumber", {
      action: "confirm",
      fieldVersion: 1,
    });
    expect(failed.status).toBe(409);
    expect(codeOf(failed)).toBe("not_in_review");
    expect((await postReopen(other.browser, other.id, 1)).status).toBe(409);
  });

  // ---- the reasons a correction cleared ----------------------------------------------------------

  it("answers the reasons a correction cleared, and keeps the rest of the first reading", async () => {
    const { browser, id } = await fresh();
    const flag = (fieldId: string, reasons: string[], value?: string) =>
      prismaOf(t).documentField.updateMany({
        where: { fieldId, extraction: { documentId: id } },
        data: { reasons, ...(value === undefined ? {} : { value }) },
      });
    // The first reader saw 50 x 14.25 = 999.00 and flagged the line.
    await flag(
      "lines.amount[0]",
      ["line_does_not_multiply", "close_match"],
      "999.00",
    );
    await flag("lines.quantity[0]", ["line_does_not_multiply"]);
    await flag("lines.unitPrice[0]", ["line_does_not_multiply"]);
    const flagged = await fieldsOf(browser, id);
    expect(
      flagged.fields.find((f) => f.id === "lines.quantity[0]")?.review
        .clearedReasons,
    ).toEqual([]);

    const res = await putField(browser, id, "lines.amount[0]", {
      action: "correct",
      fieldVersion: 1,
      value: "712.50",
    });
    expect(res.status).toBe(200);
    const { field, cleared } = documentFieldDecisionResponseSchema.parse(
      res.body,
    ).data;
    expect(field.reasons).toEqual(["line_does_not_multiply", "close_match"]);
    expect(field.review.clearedReasons).toEqual(["line_does_not_multiply"]);
    expect(cleared.map((c) => c.fieldId).sort()).toEqual(
      ["lines.amount[0]", "lines.quantity[0]", "lines.unitPrice[0]"].sort(),
    );
    const again = await fieldsOf(browser, id);
    expect(
      again.fields.find((f) => f.id === "lines.quantity[0]")?.review
        .clearedReasons,
    ).toEqual(["line_does_not_multiply"]);
  });

  // ---- who may ask ------------------------------------------------------------------------------------

  it("answers 401 with no session, on every route", async () => {
    const calls = [
      putField(null, NO_SUCH, "poNumber", {
        action: "confirm",
        fieldVersion: 1,
      }),
      putLine(null, NO_SUCH, 0, { action: "drop", documentVersion: 1 }),
      postConfirm(null, NO_SUCH, 1),
      postReopen(null, NO_SUCH, 1),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(401);
  });

  it("answers 403 at the guard to a role without documents.review, before the service, and audits it as the guard does", async () => {
    const { id } = await fresh();
    const find = vi.spyOn(t.app.get(DocumentRepository), "findById");
    const before = (await rowsOf("auth.permission.refused")).length;
    const manager = await demoSignIn(t, "PRODUCT_MANAGER");
    const calls = [
      await putField(manager, id, "poNumber", {
        action: "confirm",
        fieldVersion: 1,
      }),
      await putLine(manager, id, 0, { action: "drop", documentVersion: 1 }),
      await postConfirm(manager, id, 1),
      await postReopen(manager, id, 1),
    ];
    for (const res of calls) {
      expect(res.status).toBe(403);
      expect(errorEnvelopeSchema.parse(res.body).error.code).toBe("FORBIDDEN");
    }
    expect(find).not.toHaveBeenCalled();
    find.mockRestore();
    expect((await rowsOf("auth.permission.refused")).length - before).toBe(4);
    expect(
      (await rowsOf("document.review-refused")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(0);
  });

  it("answers 403 on every route to a role that may not see prices even when it is granted documents.review, before any database read", async () => {
    const { id } = await fresh();
    const database = prismaOf(t);
    await database.rolePermission.createMany({
      data: [
        { role: "WAREHOUSE", permission: "documents.review" },
        { role: "LOGISTICS", permission: "documents.review" },
      ],
      skipDuplicates: true,
    });
    const repository = t.app.get(DocumentRepository);
    const spies = [
      vi.spyOn(repository, "findById"),
      vi.spyOn(repository, "lock"),
      vi.spyOn(repository, "extractionOf"),
    ];
    try {
      let expected = (await rowsOf("document.review-refused")).length;
      for (const role of ["WAREHOUSE", "LOGISTICS"] as const) {
        const b = await demoSignIn(t, role);
        const calls = [
          await putField(b, id, "poNumber", {
            action: "confirm",
            fieldVersion: 1,
          }),
          await putLine(b, id, 0, { action: "drop", documentVersion: 1 }),
          await postConfirm(b, id, 1),
          await postReopen(b, id, 1),
          await postConfirm(b, NO_SUCH, 1),
        ];
        for (const res of calls) {
          expect(res.status, role).toBe(403);
          expected += 1;
        }
      }
      // Each is written, every time.
      expect((await rowsOf("document.review-refused")).length).toBe(expected);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect((await rowsOf("document.review-refused")).at(-1)).toMatchObject({
        changes: { reasonCode: "price_masked", outcome: "refused" },
      });
    } finally {
      for (const spy of spies) spy.mockRestore();
      await database.rolePermission.deleteMany({
        where: {
          permission: "documents.review",
          role: { in: ["WAREHOUSE", "LOGISTICS"] },
        },
      });
    }
  });

  it("answers 404 in one shape for another visitor's document, an unknown id, an unknown field and an unknown line, on every route", async () => {
    const { browser: owner, id } = await fresh();
    const otherVisitor = await demoSignIn(t, "SUPPORT");
    // The same account signed in by password is another scope than a demo visitor.
    const samePerson = await passwordSignIn(t, await emailForRole("SUPPORT"));
    const answers: { status: number; message: string }[] = [];
    const note = (res: { status: number; body: unknown }) => {
      expect(res.status).toBe(404);
      answers.push({
        status: res.status,
        message: errorEnvelopeSchema.parse(res.body).error.message,
      });
    };
    for (const b of [otherVisitor, samePerson]) {
      note(
        await putField(b, id, "poNumber", {
          action: "confirm",
          fieldVersion: 1,
        }),
      );
      note(await putLine(b, id, 0, { action: "drop", documentVersion: 1 }));
      note(await postConfirm(b, id, 1));
      note(await postReopen(b, id, 1));
    }
    note(
      await putField(owner, NO_SUCH, "poNumber", {
        action: "confirm",
        fieldVersion: 1,
      }),
    );
    note(
      await putField(owner, id, "noSuchField", {
        action: "confirm",
        fieldVersion: 1,
      }),
    );
    note(await putLine(owner, id, 9, { action: "drop", documentVersion: 1 }));
    note(await postConfirm(owner, NO_SUCH, 1));
    note(await postReopen(owner, NO_SUCH, 1));
    expect(new Set(answers.map((a) => a.status))).toEqual(new Set([404]));
    expect(new Set(answers.map((a) => a.message)).size).toBe(1);
    expect((await getFields(otherVisitor, id)).status).toBe(404);
    // The owner's document was not touched by any of it.
    expect((await fieldRow(id, "poNumber")).reviewStatus).toBe("PENDING");
    expect((await fieldsOf(owner, id)).status).toBe("NEEDS_REVIEW");
  });

  // ---- the audit trail and the logs ---------------------------------------------------------------------

  it("writes one audit row for each change, as flat scalars, and no value, printed text or file name anywhere", async () => {
    const { browser, id } = await fresh();
    const lines = t.logLines().length;
    await putField(browser, id, "poNumber", {
      action: "confirm",
      fieldVersion: 1,
    });
    await putField(browser, id, "customerName", {
      action: "correct",
      fieldVersion: 1,
      value: TYPED,
    });
    await putField(browser, id, "customerName", {
      action: "reopen",
      fieldVersion: 2,
    });
    const v = (await fieldsOf(browser, id)).documentVersion;
    await putLine(browser, id, 1, { action: "drop", documentVersion: v });
    await putLine(browser, id, 1, {
      action: "restore",
      documentVersion: v + 1,
    });
    const decided = await decideWhatNeedsAPerson(browser, id);
    const confirmed = documentConfirmationResponseSchema.parse(
      (await postConfirm(browser, id, decided.documentVersion)).body,
    ).data;
    await postReopen(browser, id, confirmed.documentVersion);

    const mine = (await auditEvents(t)).filter(
      (e) =>
        e.entityId === id &&
        /^document\.(field-|line-|confirmed|reopened)/.test(e.action),
    );
    expect(new Set(mine.map((e) => e.action))).toEqual(
      new Set([
        "document.field-confirmed",
        "document.field-corrected",
        "document.field-reopened",
        "document.line-dropped",
        "document.line-restored",
        "document.confirmed",
        "document.reopened",
      ]),
    );
    for (const row of mine) {
      for (const [key, value] of Object.entries(row.changes ?? {})) {
        expect(
          ["string", "number", "boolean"],
          `${row.action}.${key}`,
        ).toContain(typeof value);
      }
    }
    const corrected = mine.find((e) => e.action === "document.field-corrected");
    expect(corrected?.changes).toMatchObject({
      documentId: id,
      fieldId: "customerName",
      key: "customerName",
      kind: "text",
      changedFromRead: true,
      fieldVersion: 2,
    });
    const confirmedField = mine.find(
      (e) => e.action === "document.field-confirmed",
    );
    expect(confirmedField?.changes).toMatchObject({
      fieldId: "poNumber",
      changedFromRead: false,
    });

    const text = JSON.stringify([
      await auditEvents(t),
      t.logLines().slice(lines),
    ]);
    expect(text).not.toContain(TYPED);
    expect(text).not.toContain(FILE_NAME);
    for (const value of valuesOf(PO)) expect(text).not.toContain(value);
  });

  // ---- what the database holds ------------------------------------------------------------------------

  it("holds the rules of a decision in the database, whatever writes it", async () => {
    const { id } = await fresh();
    const database = prismaOf(t);
    const field = await fieldRow(id, "poNumber");
    const write = (data: object) =>
      database.documentField.update({ where: { id: field.id }, data });
    // Decided with nobody and no time, or undecided with a final value: never half of it.
    await expect(write({ reviewStatus: "CONFIRMED" })).rejects.toThrow(
      "DocumentField_review_is_whole",
    );
    await expect(
      write({
        reviewStatus: "CONFIRMED",
        finalValue: "X",
        reviewedById: SOME_USER,
      }),
    ).rejects.toThrow("DocumentField_review_is_whole");
    await expect(write({ finalValue: "X" })).rejects.toThrow(
      "DocumentField_review_is_whole",
    );
    await expect(write({ fieldVersion: 0 })).rejects.toThrow(
      "DocumentField_version_from_one",
    );
    // A document says who confirmed it and when, or neither.
    await expect(
      database.document.update({
        where: { id },
        data: { confirmedAt: new Date() },
      }),
    ).rejects.toThrow("Document_confirmed_with_who_and_when");
    expect((await fieldRow(id, "poNumber")).reviewStatus).toBe("PENDING");
  });

  // ---- taking turns ---------------------------------------------------------------------------------------

  it("never ends CONFIRMED with an undecided field when a confirm and a reopen of a field run together", async () => {
    const { browser, id } = await fresh();
    const repository = t.app.get(DocumentRepository);
    const write = repository.decideField.bind(repository);
    // The write of a field decision takes its time, so that without the lock the confirm would land in between.
    const slow = vi
      .spyOn(repository, "decideField")
      .mockImplementation(async (...args) => {
        await new Promise((done) => setTimeout(done, 150));
        return write(...args);
      });
    try {
      for (let round = 0; round < 6; round += 1) {
        const decided = await decideWhatNeedsAPerson(browser, id);
        const target = decided.fields.find((f) => f.id === "poNumber");
        const [confirm, reopen] = await Promise.all([
          postConfirm(browser, id, decided.documentVersion),
          putField(browser, id, "poNumber", {
            action: "reopen",
            fieldVersion: target?.review.fieldVersion ?? 0,
          }),
        ]);
        const state = await fieldsOf(browser, id);
        const label = `round ${String(round)}`;
        if (state.status === "CONFIRMED") {
          // The confirm took its turn first: nothing was undecided, and the reopen found it confirmed.
          expect(state.fields.filter(needsPerson), label).toEqual([]);
          expect(confirm.status, label).toBe(200);
          expect(reopen.status, label).toBe(409);
          expect(codeOf(reopen), label).toBe("not_in_review");
          expect(
            (await postReopen(browser, id, state.documentVersion)).status,
          ).toBe(200);
        } else {
          // The reopen took its turn first: the confirm saw a document that had changed.
          expect(state.status, label).toBe("NEEDS_REVIEW");
          expect(reopen.status, label).toBe(200);
          expect(confirm.status, label).toBe(409);
        }
      }
    } finally {
      slow.mockRestore();
    }
  }, 90_000);
});

describe("the refusal rows of the decisions", () => {
  let t: TestApp;
  const h = harness(() => t);

  // Its own app: the sampler of refusals is one a minute for a person and a reason, and every
  // demo visitor of a role is one person, so the tests above would have used up its minute.
  beforeAll(async () => {
    t = await createTestApp(READING);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("writes a bad value and a stale version once a minute, and a probe every time", async () => {
    const { browser, id } = await h.fresh();
    const other = await demoSignIn(t, "SUPPORT");
    const refused = async () =>
      (await h.rowsOf("document.review-refused")).filter(
        (e) => e.entityId === id || e.entityId === NO_SUCH,
      );
    const count = async (code: string) =>
      (await refused()).filter(
        (e) => (e.changes as { reasonCode?: string }).reasonCode === code,
      ).length;

    // Sampled: two bad values of one reason, and two stale calls, leave one row each.
    for (let n = 0; n < 2; n += 1) {
      await h.putField(browser, id, "poNumber", {
        action: "correct",
        fieldVersion: 1,
        value: "",
      });
      await h.putField(browser, id, "poNumber", {
        action: "confirm",
        fieldVersion: 9,
      });
    }
    expect(await count("blank")).toBe(1);
    expect(await count("stale")).toBe(1);
    // Another reason is its own row.
    await h.putField(browser, id, "poNumber", {
      action: "correct",
      fieldVersion: 1,
      value: "a\nb",
    });
    expect(await count("line_break")).toBe(1);

    // Never sampled: someone else's document, an unknown id and an unknown field; the fields route too.
    const unknownBefore = await count("not_found");
    for (let n = 0; n < 2; n += 1) {
      await h.putField(other, id, "poNumber", {
        action: "confirm",
        fieldVersion: 1,
      });
      await h.getFields(other, id);
      await h.postConfirm(browser, NO_SUCH, 1);
      await h.putField(browser, id, "noSuchField", {
        action: "confirm",
        fieldVersion: 1,
      });
    }
    expect(await count("out_of_scope")).toBe(4);
    expect((await count("not_found")) - unknownBefore).toBe(2);
    expect(await count("field_not_found")).toBe(2);
    const stale = (await refused()).find(
      (e) => (e.changes as { reasonCode?: string }).reasonCode === "stale",
    );
    expect(stale?.changes).toMatchObject({
      route: "field.review",
      outcome: "refused",
      fieldId: "poNumber",
    });
    // A made-up field id is probing: it is not written down.
    expect(JSON.stringify(await refused())).not.toContain("noSuchField");
  });
});
