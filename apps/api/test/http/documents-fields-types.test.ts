import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DOCUMENT_FIELD_KINDS,
  DOCUMENT_KEYS_A_PERSON_DECIDES,
  DOCUMENT_FIELD_SETS,
  documentConfirmPath,
  documentFieldReviewPath,
  documentFieldsPath,
  documentFieldsResponseSchema,
  documentTypeDecisionResponseSchema,
  documentTypePath,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  type DocumentFieldKey,
  type DocumentFoundField,
  type DocumentStatus,
  type DocumentValueKind,
  type DocumentView,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { auditEvents, call, demoSignIn } from "../support/auth.js";
import type { Browser } from "../support/auth.js";
import { getDocument, postDocument, prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { DEMO_DIRECTORY } from "../support/oracle-answer.js";
import { makeCsv } from "../support/synthetic-files.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// A-2 (#65, ADR 0096): the fields of a packing list, read through the gateway
// with the Mock AI once a person decides the type. Synthetic data only: the
// demo packing lists of apps/web/public/demo-documents, and CSV files made
// here. The PI and the invoice have their own cases at the end of the file.

const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};
const MISMATCH = "pl-so-0041-mismatch.pdf";
const FILE_NAME = "zz-private-name-7742.pdf";

const demoPdf = (name: string): Buffer =>
  readFileSync(
    resolve(import.meta.dirname, "../../../web/public/demo-documents", name),
  );

/** A value of each kind that is accepted: what a person types for a field that cannot be confirmed. */
const TYPED_BY_KIND: Readonly<Record<DocumentValueKind, string>> = {
  text: "Typed text",
  address: "1 Test Road, Testport",
  date: "2026-03-05",
  money: "10.00",
  quantity: "5",
  currency: "USD",
};

const view = (body: unknown): DocumentView =>
  documentViewResponseSchema.parse(body).data;

describe("the fields of a packing list, a PI and an invoice, read once a person decides the type (ADR 0096)", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  const putType = (b: Browser, id: string, body: object) =>
    call(t, b, "put", documentTypePath(id), { csrf: true, body });
  const postConfirm = (b: Browser, id: string, documentVersion: number) =>
    call(t, b, "post", documentConfirmPath(id), {
      csrf: true,
      body: { documentVersion },
    });
  const putField = (b: Browser, id: string, fieldId: string, body: object) =>
    call(t, b, "put", documentFieldReviewPath(id, fieldId), {
      csrf: true,
      body,
    });
  const codeOf = (res: { body: unknown }): string | undefined =>
    errorEnvelopeSchema.parse(res.body).error.details?.[0]?.message;
  const viewOf = async (b: Browser, id: string) =>
    view((await getDocument(t, b, id)).body);

  async function waitFor(b: Browser, id: string, statuses: DocumentStatus[]) {
    return vi.waitFor(
      async () => {
        const current = await viewOf(b, id);
        expect(statuses).toContain(current.status);
        return current;
      },
      { timeout: 25_000, interval: 150 },
    );
  }

  async function send(
    b: Browser,
    body: Buffer,
    options: { contentType?: string; fileName?: string } = {},
  ): Promise<string> {
    const res = await postDocument(t, b, body, {
      attested: true,
      fileName: FILE_NAME,
      ...options,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    return (res.body as { data: { id: string } }).data.id;
  }

  /** A new visitor with a document read and resting for review: its type is a draft. */
  async function fresh(file = MISMATCH, role: Role = "SUPPORT") {
    const b = await demoSignIn(t, role);
    const id = await send(b, demoPdf(file));
    const done = await waitFor(b, id, ["NEEDS_REVIEW"]);
    return { b, id, done };
  }

  const featuresOf = async (id: string) =>
    (
      await prismaOf(t).aiUsageRecord.findMany({
        where: { documentId: id },
        orderBy: { occurredAt: "asc" },
      })
    ).map((row) => row.feature);

  const fieldsOf = async (b: Browser, id: string) => {
    const res = await call(t, b, "get", documentFieldsPath(id));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return documentFieldsResponseSchema.parse(res.body).data;
  };

  /** Confirms the type, and waits for the fields of the type that was decided. */
  async function typeAndRead(b: Browser, id: string, version: number) {
    const typed = await putType(b, id, {
      action: "confirm",
      documentVersion: version,
    });
    expect(typed.status, JSON.stringify(typed.body)).toBe(200);
    expect(
      documentTypeDecisionResponseSchema.parse(typed.body).data,
    ).toMatchObject({ fieldsStarted: true });
    return waitFor(b, id, ["NEEDS_REVIEW"]);
  }

  const needsPerson = (f: DocumentFoundField) =>
    f.review.status === "PENDING" &&
    (f.uncertain ||
      f.required ||
      f.review.mustBeTyped ||
      f.value === null ||
      (DOCUMENT_KEYS_A_PERSON_DECIDES as readonly string[]).includes(f.key));

  async function decideWhatNeedsAPerson(b: Browser, id: string) {
    const data = await fieldsOf(b, id);
    for (const f of data.fields.filter(needsPerson)) {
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
    return fieldsOf(b, id);
  }

  it("rests a packing list at NEEDS_REVIEW with its type and no fields, and makes one call (S2)", async () => {
    const { id, done } = await fresh();
    expect(done.classification).toMatchObject({
      type: "PACKING_LIST",
      decision: null,
    });
    expect(done.fieldsRead).toBe(false);
    expect(done.fieldsReadAs).toBeNull();
    expect(await featuresOf(id)).toEqual(["classify-document"]);
  });

  it("reads the packing list's own fields after Confirm type, with its own call and none of the PO's (S1)", async () => {
    const { b, id, done } = await fresh();
    const read = await typeAndRead(b, id, done.documentVersion);
    expect(read).toMatchObject({
      fieldsRead: true,
      fieldsReadAs: "PACKING_LIST",
    });
    expect(await featuresOf(id)).toEqual([
      "classify-document",
      "extract-packing-list",
    ]);
    const data = await fieldsOf(b, id);
    const set = DOCUMENT_FIELD_SETS.PACKING_LIST;
    const keys = new Set<DocumentFieldKey>([
      ...set.headerKeys,
      ...set.lineFieldKeys,
      ...set.totalKeys,
    ]);
    expect(data.fields.length).toBeGreaterThan(0);
    for (const field of data.fields) {
      expect(keys.has(field.key), field.key).toBe(true);
    }
    expect(data.classification?.decision?.type).toBe("PACKING_LIST");
  });

  it("reads the planted mismatch: line 0 packs 108, required, sure of, with its page and box", async () => {
    const { b, id, done } = await fresh();
    await typeAndRead(b, id, done.documentVersion);
    const data = await fieldsOf(b, id);
    const quantity = data.fields.find((f) => f.id === "lines.quantity[0]");
    expect(quantity).toMatchObject({
      key: "lines.quantity",
      value: "108",
      required: true,
    });
    expect(quantity?.confidence).toBeGreaterThanOrEqual(0.9);
    expect(quantity?.page).not.toBeNull();
    expect(quantity?.box).not.toBeNull();
    expect(data.fields.find((f) => f.id === "totalQuantity")?.value).toBe(
      "142",
    );
  });

  it("confirms the document only once the fields that need a person are decided, and audits its type and what it was read as (S9)", async () => {
    const { b, id, done } = await fresh();
    const read = await typeAndRead(b, id, done.documentVersion);
    const early = await postConfirm(b, id, read.documentVersion);
    expect(early.status).toBe(409);
    expect(codeOf(early)).toBe("fields_left");
    const decided = await decideWhatNeedsAPerson(b, id);
    const confirmed = await postConfirm(b, id, decided.documentVersion);
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect((await viewOf(b, id)).status).toBe("CONFIRMED");
    const row = (await auditEvents(t)).find(
      (e) => e.action === "document.confirmed" && e.entityId === id,
    );
    expect(row?.changes).toMatchObject({
      documentType: "PACKING_LIST",
      readAs: "PACKING_LIST",
    });
    const read2 = (await auditEvents(t)).find(
      (e) => e.action === "document.fields-read" && e.entityId === id,
    );
    expect(read2?.changes).toMatchObject({ readAs: "PACKING_LIST" });
  });

  it("serves the fields only while the type to act on is the one they were read as, and gives them back when it is changed back (S4)", async () => {
    const { b, id, done } = await fresh();
    const read = await typeAndRead(b, id, done.documentVersion);
    const before = await fieldsOf(b, id);
    const field = before.fields[0];
    if (field === undefined) throw new Error("no field was read");

    const away = await putType(b, id, {
      action: "change",
      type: "SALES_INVOICE",
      documentVersion: read.documentVersion,
    });
    expect(away.status).toBe(200);
    expect(
      documentTypeDecisionResponseSchema.parse(away.body).data.fieldsStarted,
    ).toBe(false);
    expect((await call(t, b, "get", documentFieldsPath(id))).status).toBe(409);
    const decide = await putField(b, id, field.id, {
      action: "confirm",
      fieldVersion: field.review.fieldVersion,
    });
    expect(decide.status).toBe(409);
    expect(codeOf(decide)).toBe("not_in_review");

    const back = await viewOf(b, id);
    const again = await putType(b, id, {
      action: "change",
      type: "PACKING_LIST",
      documentVersion: back.documentVersion,
    });
    expect(again.status).toBe(200);
    expect(
      documentTypeDecisionResponseSchema.parse(again.body).data.fieldsStarted,
    ).toBe(false);
    expect((await fieldsOf(b, id)).fields).toHaveLength(before.fields.length);
    expect(await featuresOf(id)).toEqual([
      "classify-document",
      "extract-packing-list",
    ]);
  });

  it("refuses to confirm a packing list decided as a customer PO, whose fields were read as a packing list: 409 not_read_as_type, audited each time (S5)", async () => {
    const { b, id, done } = await fresh();
    const read = await typeAndRead(b, id, done.documentVersion);
    const toPo = await putType(b, id, {
      action: "change",
      type: "CUSTOMER_PO",
      documentVersion: read.documentVersion,
    });
    expect(toPo.status).toBe(200);
    // Fields are stored, so no second reading starts.
    expect(
      documentTypeDecisionResponseSchema.parse(toPo.body).data.fieldsStarted,
    ).toBe(false);
    const now = await viewOf(b, id);
    for (let press = 0; press < 2; press += 1) {
      const refused = await postConfirm(b, id, now.documentVersion);
      expect(refused.status).toBe(409);
      expect(codeOf(refused)).toBe("not_read_as_type");
    }
    expect(
      (await auditEvents(t)).filter(
        (e) =>
          e.action === "document.review-refused" &&
          e.entityId === id &&
          (e.changes as { reasonCode?: string }).reasonCode ===
            "not_read_as_type",
      ),
    ).toHaveLength(2);
    expect(await featuresOf(id)).toEqual([
      "classify-document",
      "extract-packing-list",
    ]);
  });

  it("leaves a customer PO that was read and then decided a packing list with no second reading, refused at Confirm (ADR 0096, open question 5)", async () => {
    const { b, id, done } = await fresh("po-table-so-0041.pdf");
    const before = await fieldsOf(b, id);
    expect(before.fields.length).toBeGreaterThan(0);
    const toPl = await putType(b, id, {
      action: "change",
      type: "PACKING_LIST",
      documentVersion: done.documentVersion,
    });
    expect(toPl.status).toBe(200);
    expect(
      documentTypeDecisionResponseSchema.parse(toPl.body).data.fieldsStarted,
    ).toBe(false);
    expect((await call(t, b, "get", documentFieldsPath(id))).status).toBe(409);
    const now = await viewOf(b, id);
    const refused = await postConfirm(b, id, now.documentVersion);
    expect(refused.status).toBe(409);
    expect(codeOf(refused)).toBe("not_read_as_type");
    expect(await featuresOf(id)).not.toContain("extract-packing-list");
  });

  it("reads a document's fields once, whatever the order of its decisions (S6)", async () => {
    const b = await demoSignIn(t, "SUPPORT");
    const id = await send(b, packingCsv("Quotation"), {
      contentType: "text/csv",
      fileName: "sheet.csv",
    });
    let current = await waitFor(b, id, ["NEEDS_REVIEW"]);
    expect(current.classification?.type).toBe("OTHER");
    const steps = [
      ["PACKING_LIST", true],
      ["OTHER", false],
      ["PACKING_LIST", false],
      ["CUSTOMER_PO", false],
    ] as const;
    for (const [type, starts] of steps) {
      const res = await putType(b, id, {
        action: "change",
        type,
        documentVersion: current.documentVersion,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(
        documentTypeDecisionResponseSchema.parse(res.body).data.fieldsStarted,
        type,
      ).toBe(starts);
      current = await waitFor(b, id, ["NEEDS_REVIEW"]);
    }
    expect(await featuresOf(id)).toEqual([
      "classify-document",
      "extract-packing-list",
    ]);
    const extractions = await prismaOf(t).documentExtraction.findMany({
      where: { documentId: id },
    });
    expect(extractions.map((e) => e.readAs)).toEqual(["PACKING_LIST"]);
  });

  it("refuses real data at the field call of a stored type, audited, with no fields and no second type call (S12)", async () => {
    const { b, id, done } = await fresh();
    // The uploader's statement is what makes a document synthetic: take it away after the type is stored.
    await prismaOf(t).document.update({
      where: { id },
      data: { attested: false, attestedById: null },
    });
    const typed = await putType(b, id, {
      action: "confirm",
      documentVersion: done.documentVersion,
    });
    expect(typed.status).toBe(200);
    const blocked = await waitFor(b, id, ["BLOCKED_BY_POLICY"]);
    expect(blocked.reasonCode).toBe("ai_not_allowed");
    expect(blocked.fieldsRead).toBe(false);
    const rows = await prismaOf(t).aiUsageRecord.findMany({
      where: { documentId: id },
    });
    expect(rows.filter((r) => r.feature === "classify-document")).toHaveLength(
      1,
    );
    expect(
      rows
        .filter((r) => r.feature === "extract-packing-list")
        .map((r) => r.status),
    ).toEqual(["refused"]);
    expect(
      (await auditEvents(t)).some(
        (e) => e.action === "document.ai-blocked" && e.entityId === id,
      ),
    ).toBe(true);
  });

  it("holds no value, printed text, page text or file name in any audit row of the run (S14)", async () => {
    const { b, id, done } = await fresh();
    const read = await typeAndRead(b, id, done.documentVersion);
    const decided = await decideWhatNeedsAPerson(b, id);
    await postConfirm(b, id, decided.documentVersion);
    expect(read.status).toBe("NEEDS_REVIEW");
    const values = new Set<string>([FILE_NAME]);
    for (const f of decided.fields) {
      for (const v of [f.value, f.printed, f.claimed, f.review.finalValue]) {
        if (v !== null && v.length >= 5 && !/^[\d\s.,-]+$/.test(v)) {
          values.add(v);
        }
      }
    }
    // Ids, hashes and counters are taken out first: a short value matches them by chance.
    const written = JSON.stringify(
      (await auditEvents(t))
        .filter((e) => e.entityId === id)
        .map((e) => e.changes),
    ).replace(/[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{32,}/g, "");
    expect(values.size).toBeGreaterThan(3);
    for (const value of values) expect(written).not.toContain(value);
  });

  it("refuses every route to a role that may not see prices, even granted documents.review, before any read (S18)", async () => {
    const { id } = await fresh();
    const database = prismaOf(t);
    await database.rolePermission.createMany({
      data: [{ role: "WAREHOUSE", permission: "documents.review" }],
      skipDuplicates: true,
    });
    try {
      const warehouse = await demoSignIn(t, "WAREHOUSE");
      const answers = [
        await call(t, warehouse, "get", documentFieldsPath(id)),
        await putField(warehouse, id, "poNumber", {
          action: "confirm",
          fieldVersion: 1,
        }),
        await postConfirm(warehouse, id, 1),
      ];
      for (const res of answers) expect(res.status).toBe(403);
      expect(
        (await auditEvents(t)).filter(
          (e) =>
            e.action === "document.review-refused" &&
            (e.changes as { reasonCode?: string }).reasonCode ===
              "price_masked",
        ).length,
      ).toBeGreaterThanOrEqual(answers.length - 1);
    } finally {
      await database.rolePermission.deleteMany({
        where: { permission: "documents.review", role: "WAREHOUSE" },
      });
    }
  });

  /** A packing list as a sheet, with a "Cartons" column beside "Qty": no carton count may become a quantity. */
  function packingCsv(title: string): Buffer {
    return makeCsv([
      [title],
      ["Packing list number", "PL-4001"],
      ["PO number", "PO-4501"],
      ["Synthetic demo data"],
      ["Part number", "Description", "Qty", "Cartons"],
      ["SYN-A1", "Demo cable", "10", "2"],
      ["SYN-B2", "Demo switch", "7", "1"],
      ["Total quantity", "17"],
    ]);
  }

  it("reads a packing list sent as a sheet with a Cartons column, and every value it gives is on the sheet", async () => {
    const b = await demoSignIn(t, "SUPPORT");
    const id = await send(b, packingCsv("PACKING LIST"), {
      contentType: "text/csv",
      fileName: "sheet.csv",
    });
    const done = await waitFor(b, id, ["NEEDS_REVIEW"]);
    expect(done.classification?.type).toBe("PACKING_LIST");
    await typeAndRead(b, id, done.documentVersion);
    const data = await fieldsOf(b, id);
    const sheet = packingCsv("PACKING LIST").toString("utf8");
    for (const f of data.fields) {
      if (f.value !== null) expect(sheet, f.id).toContain(f.printed ?? f.value);
    }
    const quantities = data.fields
      .filter((f) => f.key === "lines.quantity")
      .map((f) => f.value);
    expect(quantities).toEqual(["10", "7"]);
  });

  it("reads a PI after Confirm type with its own call and its own keys, and leaves the due amounts to a person, whatever their confidence (S1, S20)", async () => {
    const { b, id, done } = await fresh("pi-so-0063.pdf");
    expect(done.classification).toMatchObject({
      type: "PROFORMA_INVOICE",
      decision: null,
    });
    expect(done.fieldsRead).toBe(false);
    expect(await featuresOf(id)).toEqual(["classify-document"]);
    const read = await typeAndRead(b, id, done.documentVersion);
    expect(read).toMatchObject({
      fieldsRead: true,
      fieldsReadAs: "PROFORMA_INVOICE",
    });
    expect(await featuresOf(id)).toEqual(["classify-document", "extract-pi"]);
    const data = await fieldsOf(b, id);
    const set = DOCUMENT_FIELD_SETS.PROFORMA_INVOICE;
    const keys = new Set<DocumentFieldKey>([
      ...set.headerKeys,
      ...set.lineFieldKeys,
      ...set.totalKeys,
    ]);
    for (const field of data.fields) {
      expect(keys.has(field.key), field.key).toBe(true);
    }
    expect(data.fields.find((f) => f.id === "piNumber")?.value).toBe(
      "PI-20261029-0001",
    );
    // A person decides each due amount, so the page cannot confirm one nobody looked at.
    const early = await postConfirm(b, id, read.documentVersion);
    expect(early.status).toBe(409);
    expect(codeOf(early)).toBe("fields_left");
    const decided = await decideWhatNeedsAPerson(b, id);
    for (const key of DOCUMENT_KEYS_A_PERSON_DECIDES) {
      const field = decided.fields.find((f) => f.key === key);
      if (field !== undefined)
        expect(field.review.status, key).not.toBe("PENDING");
    }
    const confirmed = await postConfirm(b, id, decided.documentVersion);
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(
      (await auditEvents(t)).find(
        (e) => e.action === "document.confirmed" && e.entityId === id,
      )?.changes,
    ).toMatchObject({
      documentType: "PROFORMA_INVOICE",
      readAs: "PROFORMA_INVOICE",
    });
  });

  it("reads an invoice after Confirm type with its own call and its own keys, and refuses it as a PI (S1, S5)", async () => {
    const { b, id, done } = await fresh("invoice-so-0001.pdf");
    expect(done.classification).toMatchObject({
      type: "SALES_INVOICE",
      decision: null,
    });
    const read = await typeAndRead(b, id, done.documentVersion);
    expect(read.fieldsReadAs).toBe("SALES_INVOICE");
    expect(await featuresOf(id)).toEqual([
      "classify-document",
      "extract-invoice",
    ]);
    const data = await fieldsOf(b, id);
    const set = DOCUMENT_FIELD_SETS.SALES_INVOICE;
    const keys = new Set<DocumentFieldKey>([
      ...set.headerKeys,
      ...set.lineFieldKeys,
      ...set.totalKeys,
    ]);
    expect(data.fields.length).toBeGreaterThan(0);
    for (const field of data.fields) {
      expect(keys.has(field.key), field.key).toBe(true);
    }
    const away = await putType(b, id, {
      action: "change",
      type: "PROFORMA_INVOICE",
      documentVersion: read.documentVersion,
    });
    expect(away.status).toBe(200);
    const refused = await postConfirm(
      b,
      id,
      documentTypeDecisionResponseSchema.parse(away.body).data.documentVersion,
    );
    expect(refused.status).toBe(409);
    expect(codeOf(refused)).toBe("not_read_as_type");
  });

  it("holds no bank detail as a field of a PI, though its page prints a payment box (ADR 0096 decision 10)", async () => {
    const { b, id, done } = await fresh("pi-so-0075.pdf");
    await typeAndRead(b, id, done.documentVersion);
    const data = await fieldsOf(b, id);
    // The field keys are a closed list with no bank word, so only the printed
    // strings of the box can show a leak: they are read from the demo's truth.
    const truth = JSON.parse(
      readFileSync(resolve(DEMO_DIRECTORY, "pi-so-0075.json"), "utf8"),
    ) as { fields: { key: string; value: string }[] };
    const printedBank = truth.fields
      .filter((f) =>
        ["bankBeneficiary", "bankName", "bankAccountNo", "swiftCode"].includes(
          f.key,
        ),
      )
      .map((f) => f.value);
    expect(printedBank).toHaveLength(4);
    expect(data.fields.length).toBeGreaterThan(0);
    for (const field of data.fields) {
      for (const text of [field.value, field.printed, field.claimed]) {
        for (const bank of printedBank) {
          expect(text ?? "", `${field.id} holds ${bank}`).not.toContain(bank);
        }
      }
    }
    // The box stays in the page text that is stored, where the payee's rules
    // read it (documents-payee.test.ts): only the field list leaves it out.
    const pages = await prismaOf(t).documentPage.findMany({
      where: { documentId: id },
    });
    const stored = JSON.stringify(pages.map((p) => p.segments));
    expect(stored).toContain("DEMOZZ00");
  });
});
