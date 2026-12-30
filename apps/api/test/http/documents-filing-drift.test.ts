import {
  documentLineReviewPath,
  documentFieldReviewPath,
  documentPath,
  documentTypePath,
  orderAttachmentsPath,
  orderFromDocumentPath,
  orderSeedResponseSchema,
  salesOrderResponseSchema,
  type OrderSeed,
  type SalesOrderDetail,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import {
  expectFilingFresh,
  storedFiling,
} from "../support/document-filing-drift.js";
import { documentsHarness } from "../support/documents-review-harness.js";
import { makePdf, postDocument } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// The stored filing must equal the filing computed from the document's own
// rows after every flow that changes a fact it holds. The facts are read
// through the repositories and the tables, not through the filing service, and
// each flow also states literal values, so a writer nobody refreshed fails
// here and a loader that forgot a fact cannot agree with itself.

const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};
const PO = "po-boxed-so-0102.pdf";
const O = `${API}/orders`;
const CUSTOMER = "C-0036";
const SAME = "the stored filing equals the filing computed from scratch";
const PART_0 = { partNo: "LXZZ0137-BNNNG", partKey: "lxzz0137bnnng" };
const PART_1 = { partNo: "90ZZ0065-M01", partKey: "90zz0065m01" };

describe("filing never drifts from its document", () => {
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

  // One PO carried through the flows in order, and one plain upload for the others.
  let po: { browser: Browser; id: string };
  let order: SalesOrderDetail;
  let plain: { browser: Browser; id: string };
  let draft: SalesOrderDetail;

  const documentVersion = async () =>
    (await h.fieldsOf(po.browser, po.id)).documentVersion;
  const seedOf = async (): Promise<OrderSeed> => {
    const res = await call(t, po.browser, "get", orderFromDocumentPath(po.id));
    expect(res.status, res.text).toBe(200);
    return orderSeedResponseSchema.parse(res.body).data;
  };
  const voidIt = (b: Browser, o: SalesOrderDetail) =>
    call(t, b, "post", `${O}/${o.orderNo}/void`, {
      csrf: true,
      body: { version: o.version, reason: "Test clean-up" },
    });

  it(`after an upload, ${SAME}`, async () => {
    const browser = await demoSignIn(t, "SUPPORT");
    const res = await postDocument(t, browser, makePdf("drift"), {
      attested: true,
      fileName: "Drift Upload.PDF",
    });
    expect(res.status).toBe(202);
    plain = { browser, id: (res.body as { data: { id: string } }).data.id };
    expect(await expectFilingFresh(t, plain.id)).toMatchObject({
      docType: null,
      searchText: "drift upload.pdf",
      parts: [],
    });
  });

  it(`after the fields are read, ${SAME}`, async () => {
    po = await h.fresh(PO);
    expect(await expectFilingFresh(t, po.id)).toMatchObject({
      docType: "CUSTOMER_PO",
      poNo: "PO-IN-4807",
      amount: "7862.10",
      valuesConfirmed: false,
      parts: [PART_1, PART_0],
    });
  });

  it(`after a field is corrected, ${SAME}`, async () => {
    const data = await h.fieldsOf(po.browser, po.id);
    const field = data.fields.find((f) => f.key === "poNumber");
    const res = await call(
      t,
      po.browser,
      "put",
      documentFieldReviewPath(po.id, field?.id ?? ""),
      {
        csrf: true,
        body: {
          action: "correct",
          fieldVersion: field?.review.fieldVersion,
          value: "PO-IN-9001",
        },
      },
    );
    expect(res.status, res.text).toBe(200);
    expect(await expectFilingFresh(t, po.id)).toMatchObject({
      poNo: "PO-IN-9001",
      poKey: "poin9001",
    });
  });

  it(`after a line is dropped, ${SAME}`, async () => {
    const res = await call(
      t,
      po.browser,
      "put",
      documentLineReviewPath(po.id, 1),
      {
        csrf: true,
        body: { action: "drop", documentVersion: await documentVersion() },
      },
    );
    expect(res.status, res.text).toBe(200);
    expect((await expectFilingFresh(t, po.id))?.parts).toEqual([PART_0]);
  });

  it(`after the type is decided, ${SAME}`, async () => {
    const res = await call(t, po.browser, "put", documentTypePath(po.id), {
      csrf: true,
      body: {
        action: "change",
        type: "CUSTOMER_PO",
        documentVersion: await documentVersion(),
      },
    });
    expect(res.status, res.text).toBe(200);
    expect(await expectFilingFresh(t, po.id)).toMatchObject({
      docType: "CUSTOMER_PO",
      typeDecided: true,
    });
  });

  it(`after the document is confirmed, ${SAME}`, async () => {
    await h.decideWhatNeedsAPerson(po.browser, po.id);
    expect((await storedFiling(t, po.id))?.valuesConfirmed).toBe(false);
    const res = await h.postConfirm(po.browser, po.id, await documentVersion());
    expect(res.status, res.text).toBe(200);
    // Confirming takes every value that was only read as read: all of them are decided now.
    expect(await expectFilingFresh(t, po.id)).toMatchObject({
      poNo: "PO-IN-9001",
      valuesConfirmed: true,
    });
  });

  it(`after the document is reopened, ${SAME}`, async () => {
    const res = await h.postReopen(po.browser, po.id, await documentVersion());
    expect(res.status, res.text).toBe(200);
    expect(await expectFilingFresh(t, po.id)).toMatchObject({
      poNo: "PO-IN-9001",
      valuesConfirmed: true,
    });
    const confirm = await h.postConfirm(
      po.browser,
      po.id,
      await documentVersion(),
    );
    expect(confirm.status, confirm.text).toBe(200);
  });

  it(`after an order is made from it, ${SAME}`, async () => {
    const seed = await seedOf();
    const res = await call(t, po.browser, "post", O, {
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
    order = salesOrderResponseSchema.parse(res.body).data;
    expect(await expectFilingFresh(t, po.id)).toMatchObject({
      orderNo: order.orderNo,
      orderLinkKind: "MADE_FROM",
    });
  });

  it(`after that order is voided, ${SAME}`, async () => {
    expect((await voidIt(po.browser, order)).status).toBe(200);
    expect(await expectFilingFresh(t, po.id)).toMatchObject({
      orderNo: null,
      orderLinkKind: null,
    });
  });

  it(`after a file is attached to an order, ${SAME}`, async () => {
    const res = await call(t, plain.browser, "post", O, {
      csrf: true,
      body: {
        customerNo: customer.no,
        externalDocumentNo: `PO-DRIFT-${String(Date.now())}`,
        orderDate: "2026-11-10",
        shipmentDate: null,
        prepaymentPercent: "0",
        lines: [{ itemNo: item.no, quantity: "5", unitPrice: "12.50" }],
      },
    });
    expect(res.status, res.text).toBe(201);
    draft = salesOrderResponseSchema.parse(res.body).data;
    const attach = await call(
      t,
      plain.browser,
      "post",
      orderAttachmentsPath(draft.orderNo),
      { csrf: true, body: { documentId: plain.id } },
    );
    expect(attach.status, attach.text).toBe(201);
    expect(await expectFilingFresh(t, plain.id)).toMatchObject({
      orderNo: draft.orderNo,
      orderLinkKind: "ATTACHED",
    });
  });

  it(`after an order with an attached file is voided, ${SAME}`, async () => {
    expect((await voidIt(plain.browser, draft)).status).toBe(200);
    expect(await expectFilingFresh(t, plain.id)).toMatchObject({
      orderNo: null,
      orderLinkKind: null,
    });
  });

  it("after a delete there is no filing to compare, and none is left", async () => {
    // A confirmed document is reopened before it can be deleted.
    expect(
      (await h.postReopen(po.browser, po.id, await documentVersion())).status,
    ).toBe(200);
    for (const { browser, id } of [po, plain]) {
      const res = await call(t, browser, "delete", documentPath(id), {
        csrf: true,
      });
      expect(res.status, res.text).toBe(200);
      expect(await storedFiling(t, id)).toBeNull();
    }
  });
});
