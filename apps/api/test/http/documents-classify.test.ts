import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  documentConfirmPath,
  documentFieldReviewPath,
  documentFieldsPath,
  documentTypeDecisionResponseSchema,
  documentTypePath,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  type DocumentStatus,
  type DocumentView,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { auditEvents, call, demoSignIn } from "../support/auth.js";
import type { Browser } from "../support/auth.js";
import { getDocument, postDocument, prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { makeCsv } from "../support/synthetic-files.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// The type of each kind of document, read through the gateway with the Mock AI
// (A-1, ADR 0095). Synthetic data only: the demo documents of
// apps/web/public/demo-documents, and CSV files made here with a title row.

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

/** A name that must never reach an audit row. */
const PRIVATE_NAME = "zz-private-name-5521";

const view = (body: unknown): DocumentView =>
  documentViewResponseSchema.parse(body).data;

async function waitFor(
  t: TestApp,
  browser: Browser,
  id: string,
  statuses: DocumentStatus[],
): Promise<DocumentView> {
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

async function send(
  t: TestApp,
  browser: Browser,
  body: Buffer,
  options: { contentType?: string; fileName?: string } = {},
): Promise<string> {
  const res = await postDocument(t, browser, body, {
    attested: true,
    ...options,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return (res.body as { data: { id: string } }).data.id;
}

const csvOf = (title: string): Buffer =>
  makeCsv([
    [title, "ref 4501"],
    ["Synthetic demo data"],
    ["Part", "Qty"],
    ["SYN-1", "4"],
  ]);

const featuresOf = async (t: TestApp, documentId: string) =>
  (
    await prismaOf(t).aiUsageRecord.findMany({
      where: { documentId },
      orderBy: { occurredAt: "asc" },
    })
  ).map((row) => row.feature);

describe("the type of each kind of document", () => {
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

  it("reads the boxed PO as a customer PO, goes on to its fields, and makes two calls", async () => {
    const id = await send(t, support, demoPdf("po-boxed-so-0102.pdf"), {
      fileName: `${PRIVATE_NAME}.pdf`,
    });
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.classification).toMatchObject({
      type: "CUSTOMER_PO",
      uncertain: false,
      mustBeChosen: false,
      decision: null,
      reader: { mock: true, promptVersion: "classify-document/1" },
    });
    expect(done.classification?.confidence).toBeLessThan(1);
    expect(done.fieldsRead).toBe(true);
    expect(done.steps.map((s) => [s.key, s.state])).toEqual([
      ["stored", "done"],
      ["read", "done"],
      ["type", "done"],
      ["fields", "done"],
    ]);
    expect(await featuresOf(t, id)).toEqual([
      "classify-document",
      "extract-po",
    ]);
    const fields = await call(t, support, "get", documentFieldsPath(id));
    expect(fields.status).toBe(200);
    expect(
      (fields.body as { data: { classification: { type: string } } }).data
        .classification.type,
    ).toBe("CUSTOMER_PO");
  });

  it.each([
    ["a demo PI", "pi-so-0051.pdf", "PROFORMA_INVOICE"],
    ["a packing list", "pl-so-0026.pdf", "PACKING_LIST"],
    ["the invoice", "invoice-so-0001.pdf", "SALES_INVOICE"],
  ] as const)(
    "reads %s as its own type and rests at NEEDS_REVIEW with no fields, never sent to the PO reader (S6)",
    async (_what, file, type) => {
      const id = await send(t, support, demoPdf(file));
      const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
      expect(done.classification?.type).toBe(type);
      expect(done.classification?.reader.mock).toBe(true);
      expect(done.classification?.confidence).toBeLessThan(1);
      expect(done.fieldsRead).toBe(false);
      expect(done.steps.map((s) => [s.key, s.state])).toEqual([
        ["stored", "done"],
        ["read", "done"],
        ["type", "done"],
      ]);
      expect(
        (await call(t, support, "get", documentFieldsPath(id))).status,
      ).toBe(409);
      expect(await featuresOf(t, id)).toEqual(["classify-document"]);
      expect(
        await prismaOf(t).documentExtraction.count({
          where: { documentId: id },
        }),
      ).toBe(0);
    },
  );

  it.each([
    ["AIR WAYBILL", "AWB"],
    ["BILL OF LADING", "BILL_OF_LADING"],
    ["QUOTATION", "OTHER"],
  ] as const)(
    "reads a CSV titled %s as %s, with no fields",
    async (title, type) => {
      const id = await send(t, support, csvOf(title), {
        contentType: "text/csv",
        fileName: "rows.csv",
      });
      const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
      expect(done.classification?.type).toBe(type);
      expect(done.fieldsRead).toBe(false);
      expect(await featuresOf(t, id)).toEqual(["classify-document"]);
    },
  );

  it("reads a sheet with no title as OTHER, unsure, and does not read it as a PO", async () => {
    const id = await send(
      t,
      support,
      makeCsv([["Part", "Qty"], ["SYN-9", "4"], ["Synthetic demo data"]]),
      { contentType: "text/csv", fileName: "plain.csv" },
    );
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.classification).toMatchObject({
      type: "OTHER",
      uncertain: true,
      decision: null,
    });
    expect(done.classification?.reasons).toContain("not_found_on_page");
    expect(done.classification?.confidence).toBeLessThanOrEqual(0.4);
    expect(done.fieldsRead).toBe(false);
  });

  it("holds codes and counts only in its audit rows: no cited title and no file name (S14)", async () => {
    const rows = (await auditEvents(t)).filter(
      (e) => e.action === "document.classified",
    );
    expect(rows.length).toBeGreaterThanOrEqual(8);
    const written = JSON.stringify(rows);
    expect(written).not.toContain(PRIVATE_NAME);
    for (const title of [
      "PURCHASE ORDER",
      "PROFORMA INVOICE",
      "PACKING LIST",
      "AIR WAYBILL",
      "BILL OF LADING",
      "QUOTATION",
    ]) {
      expect(written, title).not.toContain(title);
    }
    expect(rows[0]).toMatchObject({
      actor: { kind: "system", name: "document-reader" },
      changes: { promptVersion: "classify-document/1", mock: true },
    });
    // Nothing in the whole trail carries the name either.
    expect(JSON.stringify(await auditEvents(t))).not.toContain(PRIVATE_NAME);
  });
});

describe("a document read where the data is real", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({ ...READING, DATA_ORIGIN: "real" });
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("is refused at the type call, audited, with no PO call and no type stored (S11)", async () => {
    const id = await send(t, support, demoPdf("po-boxed-so-0102.pdf"));
    const done = await waitFor(t, support, id, ["BLOCKED_BY_POLICY"]);
    expect(done.reasonCode).toBe("ai_not_allowed");
    expect(done.classification).toBeNull();
    // The gateway writes a row for the refused call, and none for a PO call.
    expect(await featuresOf(t, id)).toEqual(["classify-document"]);
    expect(
      await prismaOf(t).aiUsageRecord.count({
        where: { documentId: id, status: "ok" },
      }),
    ).toBe(0);
    const events = await auditEvents(t);
    expect(
      events.filter(
        (e) => e.action === "document.ai-blocked" && e.entityId === id,
      ),
    ).toHaveLength(1);
    const refused = events.filter((e) => e.action === "ai.destination.refused");
    expect(refused.length).toBeGreaterThan(0);
    expect(JSON.stringify(refused)).toContain("classify-document");
    expect(
      await prismaOf(t).documentClassification.count({
        where: { documentId: id },
      }),
    ).toBe(0);
  });
});

describe("a person decides the type (ADR 0095)", () => {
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

  const putType = (b: Browser | null, id: string, body: object) =>
    call(t, b, "put", documentTypePath(id), { csrf: true, body });
  const postConfirm = (
    b: Browser | null,
    id: string,
    documentVersion: number,
  ) =>
    call(t, b, "post", documentConfirmPath(id), {
      csrf: true,
      body: { documentVersion },
    });
  const viewOf = async (b: Browser, id: string) =>
    view((await getDocument(t, b, id)).body);
  const codeOf = (res: { body: unknown }): string | undefined =>
    errorEnvelopeSchema.parse(res.body).error.details?.[0]?.message;
  const refusals = async (id: string) =>
    (await auditEvents(t))
      .filter((e) => e.action === "document.review-refused")
      .filter((e) => e.entityId === id)
      .map((e) => e.changes);
  const classificationRow = (id: string) =>
    prismaOf(t).documentClassification.findUniqueOrThrow({
      where: { documentId: id },
    });

  /** A new visitor with a PI read and resting for a person: its type is a draft. */
  async function freshPi(browser: Browser | null = null) {
    const b = browser ?? (await demoSignIn(t, "SUPPORT"));
    const id = await send(t, b, demoPdf("pi-so-0063.pdf"), {
      fileName: `${PRIVATE_NAME}.pdf`,
    });
    const done = await waitFor(t, b, id, ["NEEDS_REVIEW"]);
    return { b, id, done };
  }

  it("refuses to confirm the document before its type, audited, then confirms the type, which starts the PI's reader, and the document once it is an AWB (S9)", async () => {
    const { b, id, done } = await freshPi();
    expect(done.classification?.decision).toBeNull();
    const early = await postConfirm(b, id, done.documentVersion);
    expect(early.status).toBe(409);
    expect(codeOf(early)).toBe("type_left");
    expect(await refusals(id)).toContainEqual(
      expect.objectContaining({ reasonCode: "type_left", route: "confirm" }),
    );
    expect((await viewOf(b, id)).status).toBe("NEEDS_REVIEW");

    const typed = await putType(b, id, {
      action: "confirm",
      documentVersion: done.documentVersion,
    });
    expect(typed.status, JSON.stringify(typed.body)).toBe(200);
    const { data } = documentTypeDecisionResponseSchema.parse(typed.body);
    expect(data).toMatchObject({
      documentId: id,
      status: "EXTRACTING",
      documentVersion: done.documentVersion + 1,
      fieldsStarted: true,
    });
    expect(data.classification.type).toBe("PROFORMA_INVOICE");
    expect(data.classification.decision).toMatchObject({
      type: "PROFORMA_INVOICE",
      decidedById: b.session.user.id,
    });
    const read = await waitFor(t, b, id, ["NEEDS_REVIEW"]);
    expect(read.fieldsRead).toBe(true);

    // A PI's fields were read, so only the type they were read as can confirm: an AWB reads none.
    const awb = await putType(b, id, {
      action: "change",
      type: "AWB",
      documentVersion: read.documentVersion,
    });
    expect(awb.status, JSON.stringify(awb.body)).toBe(200);
    const awbVersion = documentTypeDecisionResponseSchema.parse(awb.body).data
      .documentVersion;
    const confirmed = await postConfirm(b, id, awbVersion);
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect((await viewOf(b, id)).status).toBe("CONFIRMED");
    const audit = await auditEvents(t);
    expect(
      audit.find(
        (e) => e.action === "document.type-confirmed" && e.entityId === id,
      )?.changes,
    ).toMatchObject({
      type: "PROFORMA_INVOICE",
      fieldsStarted: true,
    });
  });

  it("answers the same confirm again with 200 and writes one audit row; a confirm after a change is 409 stale", async () => {
    const { b, id, done } = await freshPi();
    const body = { action: "confirm", documentVersion: done.documentVersion };
    expect((await putType(b, id, body)).status).toBe(200);
    expect((await putType(b, id, body)).status).toBe(200);
    expect(
      (await auditEvents(t)).filter(
        (e) => e.action === "document.type-confirmed" && e.entityId === id,
      ),
    ).toHaveLength(1);

    const second = await freshPi();
    const changed = await putType(second.b, second.id, {
      action: "change",
      type: "OTHER",
      documentVersion: second.done.documentVersion,
    });
    expect(changed.status).toBe(200);
    const late = await putType(second.b, second.id, {
      action: "confirm",
      documentVersion: second.done.documentVersion + 1,
    });
    expect(late.status).toBe(409);
    expect(codeOf(late)).toBe("stale");
    const changedRow = (await auditEvents(t)).find(
      (e) => e.action === "document.type-changed" && e.entityId === second.id,
    );
    expect(changedRow?.changes).toMatchObject({
      readType: "PROFORMA_INVOICE",
      fromType: "PROFORMA_INVOICE",
      toType: "OTHER",
      mustBeChosen: false,
      fieldsStarted: false,
    });
  });

  it("refuses to confirm a type read from hidden text with 400 must_be_chosen, audited, and accepts a change to the same type (S8)", async () => {
    const { b, id, done } = await freshPi();
    await prismaOf(t).documentClassification.update({
      where: { documentId: id },
      data: { reasons: { push: "hidden_text" } },
    });
    const now = await viewOf(b, id);
    expect(now.classification?.mustBeChosen).toBe(true);
    const refused = await putType(b, id, {
      action: "confirm",
      documentVersion: done.documentVersion,
    });
    expect(refused.status).toBe(400);
    expect(codeOf(refused)).toBe("must_be_chosen");
    expect(await refusals(id)).toContainEqual(
      expect.objectContaining({
        reasonCode: "must_be_chosen",
        route: "type.review",
      }),
    );
    const chosen = await putType(b, id, {
      action: "change",
      type: "PROFORMA_INVOICE",
      documentVersion: done.documentVersion,
    });
    expect(chosen.status).toBe(200);
    expect(
      (await auditEvents(t)).find(
        (e) => e.action === "document.type-changed" && e.entityId === id,
      )?.changes,
    ).toMatchObject({ mustBeChosen: true, toType: "PROFORMA_INVOICE" });
  });

  it("refuses a role without documents.review, someone else's document, a stale version, a confirmed document, a document with no type and a type outside the seven (S12)", async () => {
    const { b, id, done } = await freshPi();
    const body = { action: "confirm", documentVersion: done.documentVersion };

    const warehouse = await demoSignIn(t, "WAREHOUSE");
    expect((await putType(warehouse, id, body)).status).toBe(403);
    expect((await putType(null, id, body)).status).toBe(401);

    const other = await demoSignIn(t, "SUPPORT");
    expect((await putType(other, id, body)).status).toBe(404);
    expect(await refusals(id)).toContainEqual(
      expect.objectContaining({ reasonCode: "out_of_scope" }),
    );

    const stale = await putType(b, id, { ...body, documentVersion: 99 });
    expect(stale.status).toBe(409);
    expect(codeOf(stale)).toBe("stale");

    const invalid = await putType(b, id, {
      action: "change",
      type: "SPR_FORM",
      documentVersion: done.documentVersion,
    });
    expect(invalid.status).toBe(400);

    await prismaOf(t).documentClassification.delete({
      where: { documentId: id },
    });
    const none = await putType(b, id, body);
    expect(none.status).toBe(409);
    expect(codeOf(none)).toBe("not_classified");
    expect(await refusals(id)).toContainEqual(
      expect.objectContaining({ reasonCode: "not_classified" }),
    );

    const second = await freshPi();
    const typed = await putType(second.b, second.id, {
      action: "change",
      type: "AWB",
      documentVersion: second.done.documentVersion,
    });
    const typedVersion = documentTypeDecisionResponseSchema.parse(typed.body)
      .data.documentVersion;
    expect((await postConfirm(second.b, second.id, typedVersion)).status).toBe(
      200,
    );
    const confirmed = await putType(second.b, second.id, {
      action: "change",
      type: "OTHER",
      documentVersion: typedVersion + 1,
    });
    expect(confirmed.status).toBe(409);
    expect(codeOf(confirmed)).toBe("not_in_review");
  });

  it("answers 403 price_masked, audited, to a role that may not see prices even when granted documents.review", async () => {
    const { id, done } = await freshPi();
    const database = prismaOf(t);
    await database.rolePermission.createMany({
      data: [{ role: "WAREHOUSE", permission: "documents.review" }],
      skipDuplicates: true,
    });
    try {
      const warehouse = await demoSignIn(t, "WAREHOUSE");
      const res = await putType(warehouse, id, {
        action: "confirm",
        documentVersion: done.documentVersion,
      });
      expect(res.status).toBe(403);
      expect(await refusals(id)).toContainEqual(
        expect.objectContaining({
          reasonCode: "price_masked",
          route: "type.review",
        }),
      );
    } finally {
      await database.rolePermission.deleteMany({
        where: { permission: "documents.review", role: "WAREHOUSE" },
      });
    }
  });

  it("never writes the reader's answer: a decision lands beside the type, which keeps its words (S13)", async () => {
    const { b, id, done } = await freshPi();
    const before = await classificationRow(id);
    await putType(b, id, {
      action: "change",
      type: "SALES_INVOICE",
      documentVersion: done.documentVersion,
    });
    const after = await classificationRow(id);
    expect(after.type).toBe(before.type);
    expect(after.confidence.toString()).toBe(before.confidence.toString());
    expect(after.reasons).toEqual(before.reasons);
    expect(after.decidedType).toBe("SALES_INVOICE");
    expect(after.decidedById).toBe(b.session.user.id);
  });

  it("reads a document as a PO at most once, and serves no PO fields while its type is not a customer PO (S15, S18)", async () => {
    const id = await send(
      t,
      support,
      makeCsv([
        ["Part", "Qty", "Price"],
        ["SYN-1001", "4", "10"],
        ["Synthetic demo data"],
      ]),
      { contentType: "text/csv", fileName: "sheet.csv" },
    );
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.classification?.type).toBe("OTHER");
    expect(done.fieldsRead).toBe(false);

    const toPo = await putType(support, id, {
      action: "change",
      type: "CUSTOMER_PO",
      documentVersion: done.documentVersion,
    });
    expect(toPo.status, JSON.stringify(toPo.body)).toBe(200);
    const started = documentTypeDecisionResponseSchema.parse(toPo.body).data;
    expect(started).toMatchObject({
      status: "EXTRACTING",
      fieldsStarted: true,
    });
    const read = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(read.fieldsRead).toBe(true);
    const runNo = (
      await prismaOf(t).document.findUniqueOrThrow({ where: { id } })
    ).runNo;
    expect(await featuresOf(t, id)).toEqual([
      "classify-document",
      "extract-po",
    ]);

    const fieldsRes = await call(t, support, "get", documentFieldsPath(id));
    expect(fieldsRes.status).toBe(200);
    const fieldId = (
      fieldsRes.body as {
        data: { fields: { id: string; review: { fieldVersion: number } }[] };
      }
    ).data.fields[0];
    if (fieldId === undefined) throw new Error("no field was read");

    const toOther = await putType(support, id, {
      action: "change",
      type: "OTHER",
      documentVersion: read.documentVersion,
    });
    expect(toOther.status).toBe(200);
    expect(
      documentTypeDecisionResponseSchema.parse(toOther.body).data.fieldsStarted,
    ).toBe(false);
    // While the type is not a customer PO, the fields are not served or decided.
    expect((await call(t, support, "get", documentFieldsPath(id))).status).toBe(
      409,
    );
    const field = await call(
      t,
      support,
      "put",
      documentFieldReviewPath(id, fieldId.id),
      {
        csrf: true,
        body: { action: "confirm", fieldVersion: fieldId.review.fieldVersion },
      },
    );
    expect(field.status).toBe(409);
    expect(codeOf(field)).toBe("not_in_review");
    expect(await refusals(id)).toContainEqual(
      expect.objectContaining({
        reasonCode: "not_in_review",
        route: "field.review",
      }),
    );

    const back = await viewOf(support, id);
    const again = await putType(support, id, {
      action: "change",
      type: "CUSTOMER_PO",
      documentVersion: back.documentVersion,
    });
    expect(again.status).toBe(200);
    expect(
      documentTypeDecisionResponseSchema.parse(again.body).data.fieldsStarted,
    ).toBe(false);
    expect(await featuresOf(t, id)).toEqual([
      "classify-document",
      "extract-po",
    ]);
    expect(
      (await prismaOf(t).document.findUniqueOrThrow({ where: { id } })).runNo,
    ).toBe(runNo);
    expect((await call(t, support, "get", documentFieldsPath(id))).status).toBe(
      200,
    );
  });

  it("still refuses to confirm a decided customer PO whose reader said it is not a PO (S10)", async () => {
    const { b, id, done } = await freshPi();
    const toPo = await putType(b, id, {
      action: "change",
      type: "CUSTOMER_PO",
      documentVersion: done.documentVersion,
    });
    expect(toPo.status).toBe(200);
    const read = await waitFor(t, b, id, ["NEEDS_REVIEW"]);
    expect(read.fieldsRead).toBe(true);
    // The reader says so by its own rules for a PI; the row is set here so that the test does not rest on them.
    await prismaOf(t).documentExtraction.update({
      where: { documentId: id },
      data: { warnings: ["not_a_po"] },
    });
    const refused = await postConfirm(b, id, read.documentVersion);
    expect(refused.status).toBe(409);
    expect(codeOf(refused)).toBe("warning_blocks_confirm");
  });

  it("refuses to confirm a decided customer PO whose fields are not stored: 409 not_read_as_type, audited each time (S5)", async () => {
    const { b, id, done } = await freshPi();
    const toPo = await putType(b, id, {
      action: "change",
      type: "CUSTOMER_PO",
      documentVersion: done.documentVersion,
    });
    expect(toPo.status).toBe(200);
    const read = await waitFor(t, b, id, ["NEEDS_REVIEW"]);
    expect(read.fieldsRead).toBe(true);
    await prismaOf(t).documentExtraction.delete({ where: { documentId: id } });
    for (let press = 0; press < 2; press += 1) {
      const refused = await postConfirm(b, id, read.documentVersion);
      expect(refused.status).toBe(409);
      expect(codeOf(refused)).toBe("not_read_as_type");
    }
    // Written every time, never sampled: one row for each press.
    expect(
      (await refusals(id)).filter(
        (row) => row?.reasonCode === "not_read_as_type",
      ),
    ).toEqual([
      expect.objectContaining({ route: "confirm" }),
      expect.objectContaining({ route: "confirm" }),
    ]);
    expect((await viewOf(b, id)).status).toBe("NEEDS_REVIEW");
  });

  it("holds codes only in the rows of its decisions: no title and no file name (S14)", async () => {
    const written = JSON.stringify(
      (await auditEvents(t)).filter((e) =>
        [
          "document.type-confirmed",
          "document.type-changed",
          "document.review-refused",
        ].includes(e.action),
      ),
    );
    expect(written).not.toContain(PRIVATE_NAME);
    expect(written).not.toContain("PROFORMA INVOICE");
  });
});
