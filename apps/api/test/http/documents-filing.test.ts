import {
  documentListSchema,
  documentPath,
  documentTypePath,
  documentFieldReviewPath,
  orderAttachmentsPath,
  orderFromDocumentPath,
  orderSeedResponseSchema,
  salesOrderResponseSchema,
  type OrderSeed,
  type SalesOrderDetail,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DocumentEraseService } from "../../src/modules/documents/document-erase.service.js";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import {
  expectFilingFresh,
  storedFiling,
} from "../support/document-filing-drift.js";
import { documentsHarness } from "../support/documents-review-harness.js";
import {
  DOCUMENTS_PATH,
  makePdf,
  postDocument,
  prismaOf,
} from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only: the demo PO of apps/web/public/demo-documents, read by
// the Mock AI. The filing is read through its repository, and at the end through
// the cabinet's search, whose own tests are in documents-search.test.ts.

const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};
const PO = "po-boxed-so-0102.pdf";
const O = `${API}/orders`;
const CUSTOMER = "C-0036";

describe("document filing", () => {
  let t: TestApp;
  const h = documentsHarness(() => t);
  const dataset = syntheticDataset();
  const [customer] = dataset.customers;
  const [item] = dataset.items;
  if (!customer || !item) throw new Error("the set is empty");

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  let sequence = 0;
  const unique = () => `${String((sequence += 1))}-${String(Date.now())}`;

  /** A file the reader cannot find a document in: it is filed on upload and stays as filed. */
  async function uploadedOnly(b: Browser, bytes = makePdf(unique())) {
    const res = await postDocument(t, b, bytes, {
      attested: true,
      fileName: "Synthetic Upload.PDF",
    });
    return {
      res,
      id: (res.body as { data: { id: string } }).data.id,
    };
  }

  async function confirmed() {
    const { browser, id } = await h.fresh(PO);
    await h.decideWhatNeedsAPerson(browser, id);
    const fields = await h.fieldsOf(browser, id);
    const res = await h.postConfirm(browser, id, fields.documentVersion);
    expect(res.status, res.text).toBe(200);
    return { browser, id };
  }

  const seedOf = async (browser: Browser, id: string): Promise<OrderSeed> => {
    const res = await call(t, browser, "get", orderFromDocumentPath(id));
    expect(res.status, res.text).toBe(200);
    return orderSeedResponseSchema.parse(res.body).data;
  };
  const saveOrder = async (browser: Browser, seed: OrderSeed) => {
    const res = await call(t, browser, "post", O, {
      csrf: true,
      body: {
        customerNo: CUSTOMER,
        externalDocumentNo: seed.externalDocumentNo,
        orderDate: seed.orderDate ?? "2026-12-01",
        shipmentDate: seed.shipmentDate,
        prepaymentPercent: "0",
        lines: seed.lines.map((line) => ({
          itemNo: line.item.matchedNo,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
        })),
        sourceDocument: {
          id: seed.document.id,
          version: seed.document.version,
          warningsChecked: seed.document.warnings,
        },
      },
    });
    expect(res.status, res.text).toBe(201);
    return salesOrderResponseSchema.parse(res.body).data;
  };
  const voidIt = (b: Browser, order: SalesOrderDetail) =>
    call(t, b, "post", `${O}/${order.orderNo}/void`, {
      csrf: true,
      body: { version: order.version, reason: "Test clean-up" },
    });

  it("files a new upload with no type and nothing confirmed", async () => {
    const browser = await demoSignIn(t, "SUPPORT");
    const { res, id } = await uploadedOnly(browser);
    expect(res.status).toBe(202);
    const filing = await storedFiling(t, id);
    expect(filing).toMatchObject({
      docType: null,
      typeDecided: false,
      poNo: null,
      amount: null,
      valuesConfirmed: false,
      orderNo: null,
      searchText: "synthetic upload.pdf",
      parts: [],
    });
    const row = await prismaOf(t).document.findUniqueOrThrow({ where: { id } });
    expect(filing?.storedById).toBe(row.uploadedById);
    expect(filing?.dedupeScope).toBe(row.dedupeScope);
  });

  it("a duplicate upload writes no second filing", async () => {
    const browser = await demoSignIn(t, "SUPPORT");
    const bytes = makePdf(unique());
    const first = await uploadedOnly(browser, bytes);
    // A mark only a refresh would overwrite: a duplicate answer must not touch the filing.
    await prismaOf(t).documentFiling.update({
      where: { documentId: first.id },
      data: { searchText: "untouched by a duplicate" },
    });
    const before = await prismaOf(t).documentFiling.findUniqueOrThrow({
      where: { documentId: first.id },
    });
    const total = await prismaOf(t).documentFiling.count();
    const second = await uploadedOnly(browser, bytes);
    expect(second.id).toBe(first.id);
    expect(second.res.status).toBe(200);
    expect(await prismaOf(t).documentFiling.count()).toBe(total);
    const after = await prismaOf(t).documentFiling.findUniqueOrThrow({
      where: { documentId: first.id },
    });
    expect(after.searchText).toBe("untouched by a duplicate");
    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  it("fields read are filed as drafts", async () => {
    const { id } = await h.fresh(PO);
    const filing = await expectFilingFresh(t, id);
    expect(filing).toMatchObject({
      docType: "CUSTOMER_PO",
      typeDecided: false,
      companyName: "Vellamar Network Stores",
      customerNo: null,
      poNo: "PO-IN-4807",
      poKey: "poin4807",
      documentDate: "2026-10-30",
      amount: "7862.10",
      currency: "USD",
      valuesConfirmed: false,
    });
    expect(filing?.parts).toEqual([
      { partNo: "90ZZ0065-M01", partKey: "90zz0065m01" },
      { partNo: "LXZZ0137-BNNNG", partKey: "lxzz0137bnnng" },
    ]);
    expect(filing?.searchText).toContain("po-in-4807");
    expect(filing?.searchText).not.toContain("7862");
  });

  it("a confirmed field is filed as confirmed", async () => {
    const { browser, id } = await h.fresh(PO);
    const data = await h.fieldsOf(browser, id);
    const poField = data.fields.find((f) => f.key === "poNumber");
    expect(poField).toBeDefined();
    const res = await call(
      t,
      browser,
      "put",
      documentFieldReviewPath(id, poField?.id ?? ""),
      {
        csrf: true,
        body: {
          action: "correct",
          fieldVersion: poField?.review.fieldVersion,
          value: "PO-IN-9001",
        },
      },
    );
    expect(res.status, res.text).toBe(200);
    // One header value is decided and the others are still drafts: not confirmed yet.
    expect(await expectFilingFresh(t, id)).toMatchObject({
      poNo: "PO-IN-9001",
      poKey: "poin9001",
      valuesConfirmed: false,
    });
    await h.decideWhatNeedsAPerson(browser, id);
    const fields = await h.fieldsOf(browser, id);
    expect(
      (await h.postConfirm(browser, id, fields.documentVersion)).status,
    ).toBe(200);
    expect(await expectFilingFresh(t, id)).toMatchObject({
      poNo: "PO-IN-9001",
      valuesConfirmed: true,
    });
  });

  it("a type decision changes the filed type", async () => {
    const { browser, id } = await h.fresh(PO);
    const data = await h.fieldsOf(browser, id);
    const res = await call(t, browser, "put", documentTypePath(id), {
      csrf: true,
      body: {
        action: "change",
        type: "OTHER",
        documentVersion: data.documentVersion,
      },
    });
    expect(res.status, res.text).toBe(200);
    expect(await expectFilingFresh(t, id)).toMatchObject({
      docType: "OTHER",
      typeDecided: true,
      // The fields were read as a PO and stay filed as one.
      poNo: "PO-IN-4807",
    });
  });

  it("reopening keeps the filing and the values", async () => {
    const { browser, id } = await confirmed();
    const before = await prismaOf(t).documentFiling.findUniqueOrThrow({
      where: { documentId: id },
    });
    const fields = await h.fieldsOf(browser, id);
    const res = await h.postReopen(browser, id, fields.documentVersion);
    expect(res.status, res.text).toBe(200);
    const after = await prismaOf(t).documentFiling.findUniqueOrThrow({
      where: { documentId: id },
    });
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(after).toMatchObject({ poNo: "PO-IN-4807", valuesConfirmed: true });
  });

  it("an order made from the document is linked, and voiding clears it", async () => {
    const { browser, id } = await confirmed();
    const order = await saveOrder(browser, await seedOf(browser, id));
    expect(await expectFilingFresh(t, id)).toMatchObject({
      orderNo: order.orderNo,
      orderLinkKind: "MADE_FROM",
    });
    expect((await storedFiling(t, id))?.searchText).toContain(
      order.orderNo.toLowerCase(),
    );
    expect((await voidIt(browser, order)).status).toBe(200);
    expect(await expectFilingFresh(t, id)).toMatchObject({
      orderNo: null,
      orderLinkKind: null,
    });
  });

  it("an attachment links an order, and voiding the order frees it", async () => {
    // A document an order was made from refuses an attachment, so a made-from
    // link never meets an attached one; the record rule is a unit test.
    const browser = await demoSignIn(t, "SUPPORT");
    const draft = await call(t, browser, "post", O, {
      csrf: true,
      body: {
        customerNo: customer.no,
        externalDocumentNo: `PO-FILE-${unique()}`,
        orderDate: "2026-11-10",
        shipmentDate: null,
        prepaymentPercent: "0",
        lines: [{ itemNo: item.no, quantity: "5", unitPrice: "12.50" }],
      },
    });
    expect(draft.status, draft.text).toBe(201);
    const order = salesOrderResponseSchema.parse(draft.body).data;
    const { id } = await uploadedOnly(browser);
    const attach = await call(
      t,
      browser,
      "post",
      orderAttachmentsPath(order.orderNo),
      {
        csrf: true,
        body: { documentId: id },
      },
    );
    expect(attach.status, attach.text).toBe(201);
    expect(await expectFilingFresh(t, id)).toMatchObject({
      orderNo: order.orderNo,
      orderLinkKind: "ATTACHED",
    });
    const list = await call(t, browser, "get", DOCUMENTS_PATH);
    expect(documentListSchema.parse(list.body).data).toMatchObject([
      { id, orderNo: order.orderNo, orderLink: "ATTACHED" },
    ]);
    expect((await voidIt(browser, order)).status).toBe(200);
    expect(await expectFilingFresh(t, id)).toMatchObject({
      orderNo: null,
      orderLinkKind: null,
    });
  });

  it("a document is found the moment it is filed: by its PO number once it is read, and by its order while there is one", async () => {
    const find = async (browser: Browser, typed: string) => {
      const query = new URLSearchParams({ search: typed }).toString();
      const res = await call(t, browser, "get", `${DOCUMENTS_PATH}?${query}`);
      return documentListSchema.parse(res.body);
    };
    const read = await h.fresh(PO);
    expect(await find(read.browser, "PO-IN-4807")).toMatchObject({
      data: [{ id: read.id, valuesConfirmed: false, orderNo: null }],
      meta: { total: 1, close: false },
    });

    const { browser, id } = await confirmed();
    const order = await saveOrder(browser, await seedOf(browser, id));
    expect(await find(browser, order.orderNo)).toMatchObject({
      data: [
        {
          id,
          state: "confirmed",
          valuesConfirmed: true,
          orderNo: order.orderNo,
          orderLink: "MADE_FROM",
        },
      ],
      meta: { total: 1, close: false },
    });
    expect((await voidIt(browser, order)).status).toBe(200);
    const after = await find(browser, order.orderNo);
    expect(after.data.map((row) => row.id)).toEqual([]);
  });

  it("a delete removes the filing", async () => {
    const { browser, id } = await h.fresh(PO);
    expect(await storedFiling(t, id)).not.toBeNull();
    const res = await call(t, browser, "delete", documentPath(id), {
      csrf: true,
    });
    expect(res.status, res.text).toBe(200);
    expect(await storedFiling(t, id)).toBeNull();
    expect(
      await prismaOf(t).documentFilingPart.count({ where: { documentId: id } }),
    ).toBe(0);
    // The tombstone stays for the upload limits.
    expect(await prismaOf(t).document.count({ where: { id } })).toBe(1);
  });

  it("the retention sweep removes the filing", async () => {
    const { id } = await h.fresh(PO);
    expect(await storedFiling(t, id)).not.toBeNull();
    expect(
      await t.app.get(DocumentEraseService).purge(id, "filing-retention"),
    ).toBe("erased");
    expect(await storedFiling(t, id)).toBeNull();
    const stale = await prismaOf(t).$queryRaw<{ count: bigint }[]>`
      SELECT count(*) FROM "DocumentFiling" AS f JOIN "Document" AS d ON d."id" = f."documentId"
      WHERE d."status" = 'DELETED'`;
    expect(stale[0]?.count).toBe(0n);
  });
});
