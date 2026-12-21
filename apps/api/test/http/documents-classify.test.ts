import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  documentFieldsPath,
  documentViewResponseSchema,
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
