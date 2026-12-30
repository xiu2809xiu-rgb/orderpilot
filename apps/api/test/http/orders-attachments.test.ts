import {
  ATTACHMENT_REFUSAL_PATH,
  ORDER_ATTACHMENTS_MAX,
  documentPath,
  errorEnvelopeSchema,
  orderAttachmentListResponseSchema,
  orderAttachmentResponseSchema,
  orderAttachmentsPath,
  orderFromDocumentPath,
  orderSeedResponseSchema,
  salesOrderResponseSchema,
  type OrderAttachment,
  type Role,
  type SalesOrderDetail,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { documentsHarness } from "../support/documents-review-harness.js";
import { makePdf, postDocument, prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only. A file is uploaded through POST /documents and then
// attached to an order: the link, its audit row and who may see what (#656).

const O = `${API}/orders`;
const FILE_NAME = "private-attachment-name-7731.pdf";
const NO_SUCH = "0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("files attached to an order", () => {
  let t: TestApp;
  const h = documentsHarness(() => t);
  const dataset = syntheticDataset();
  const [customer] = dataset.customers;
  const [item] = dataset.items;
  if (!customer || !item) throw new Error("the set is empty");

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      DOCUMENT_READ_ENABLED: "true",
      DOCUMENT_UPLOADS_PER_HOUR: "500",
      DOCUMENT_UPLOADS_PER_DAY: "5000",
    });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  let sequence = 0;
  const unique = () => `${String((sequence += 1))}-${String(Date.now())}`;

  const draftBy = async (b: Browser): Promise<SalesOrderDetail> => {
    const res = await call(t, b, "post", O, {
      csrf: true,
      body: {
        customerNo: customer.no,
        externalDocumentNo: `PO-ATT-${unique()}`,
        orderDate: "2026-11-10",
        shipmentDate: null,
        prepaymentPercent: "0",
        lines: [{ itemNo: item.no, quantity: "5", unitPrice: "12.50" }],
      },
    });
    expect(res.status, res.text).toBe(201);
    return salesOrderResponseSchema.parse(res.body).data;
  };
  const upload = async (b: Browser): Promise<string> => {
    const res = await postDocument(t, b, makePdf(unique()), {
      attested: true,
      fileName: FILE_NAME,
    });
    expect(res.status, res.text).toBe(202);
    return (res.body as { data: { id: string } }).data.id;
  };
  const attach = (b: Browser | null, orderNo: string, documentId: string) =>
    call(t, b, "post", orderAttachmentsPath(orderNo), {
      csrf: true,
      body: { documentId },
    });
  const listOf = async (b: Browser, orderNo: string) => {
    const res = await call(t, b, "get", orderAttachmentsPath(orderNo));
    expect(res.status, res.text).toBe(200);
    return orderAttachmentListResponseSchema.parse(res.body).data;
  };
  const codeOf = (res: { body: unknown }) =>
    errorEnvelopeSchema
      .parse(res.body)
      .error.details?.find((d) => d.path === ATTACHMENT_REFUSAL_PATH)?.message;
  const rowsOf = async (action: string) =>
    (await auditEvents(t)).filter((e) => e.action === action);
  const linkCount = (documentId: string) =>
    prismaOf(t).salesOrderAttachment.count({ where: { documentId } });
  const voidIt = (b: Browser, order: SalesOrderDetail) =>
    call(t, b, "post", `${O}/${order.orderNo}/void`, {
      csrf: true,
      body: { version: order.version, reason: "Test clean-up" },
    });

  it("answers 401 with no session and 403 for a role that lacks one of the two permissions, auditing each refusal", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    const id = await upload(support);
    expect((await attach(null, order.orderNo, id)).status).toBe(401);
    const before = (await rowsOf("auth.permission.refused")).length;
    // Product Manager edits orders but never uploads; the other two do neither.
    for (const role of ["PRODUCT_MANAGER", "WAREHOUSE", "FINANCE"] as Role[]) {
      const browser = await demoSignIn(t, role);
      const res = await attach(browser, order.orderNo, id);
      expect(res.status, role).toBe(403);
    }
    expect((await rowsOf("auth.permission.refused")).length).toBe(before + 3);
    expect(await linkCount(id)).toBe(0);
    // Without the CSRF header the write is refused before any rule.
    const noCsrf = await call(
      t,
      support,
      "post",
      orderAttachmentsPath(order.orderNo),
      { body: { documentId: id } },
    );
    expect(noCsrf.status).toBe(403);
    expect(await linkCount(id)).toBe(0);
  });

  it("links the uploader's own file in one audited step, with no file name in the row", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    const id = await upload(support);
    const res = await attach(support, order.orderNo, id);
    expect(res.status, res.text).toBe(201);
    const made = orderAttachmentResponseSchema.parse(res.body).data;
    expect(made).toMatchObject({
      mine: true,
      documentId: id,
      fileName: FILE_NAME,
    });
    expect(await linkCount(id)).toBe(1);
    const rows = (await rowsOf("order.attachment-added")).filter(
      (e) => e.entityId === order.orderNo,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.changes).toEqual({ documentId: id, attachments: 1 });
    expect(JSON.stringify(rows[0])).not.toContain(FILE_NAME);
    // The order itself did not change: its version is the one it had.
    const read = await call(t, support, "get", `${O}/${order.orderNo}`);
    expect(salesOrderResponseSchema.parse(read.body).data.version).toBe(
      order.version,
    );
  });

  it("gives the file's name and id to its uploader only, and names nobody", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    const id = await upload(support);
    expect((await attach(support, order.orderNo, id)).status).toBe(201);
    const mine = await listOf(support, order.orderNo);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      mine: true,
      documentId: id,
      fileName: FILE_NAME,
    });
    for (const role of ["SUPPORT", "PRODUCT_MANAGER", "WAREHOUSE"] as Role[]) {
      const other = await demoSignIn(t, role);
      const seen = await call(
        t,
        other,
        "get",
        orderAttachmentsPath(order.orderNo),
      );
      expect(seen.status, role).toBe(200);
      const list = orderAttachmentListResponseSchema.parse(seen.body).data;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        mine: false,
        documentId: null,
        fileName: null,
      });
      expect(seen.text).not.toContain(FILE_NAME);
      expect(seen.text).not.toContain(id);
      expect(seen.text).not.toMatch(/uploadedBy|displayName|Support/);
    }
  });

  it("refuses someone else's document and a deleted one with one code, auditing each once and writing no link", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const stranger = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    const theirs = await upload(stranger);
    const before = (await rowsOf("order.attachment.refused")).length;
    const res = await attach(support, order.orderNo, theirs);
    expect(res.status, res.text).toBe(404);
    expect(codeOf(res)).toBe("document_not_found");
    expect(res.text).not.toContain(FILE_NAME);

    const mine = await upload(support);
    const gone = await call(t, support, "delete", documentPath(mine), {
      csrf: true,
    });
    expect(gone.status, gone.text).toBe(200);
    const deleted = await attach(support, order.orderNo, mine);
    expect(deleted.status).toBe(404);
    expect(codeOf(deleted)).toBe("document_not_found");

    const unknown = await attach(support, order.orderNo, NO_SUCH);
    expect(unknown.status).toBe(404);
    expect(codeOf(unknown)).toBe("document_not_found");

    const rows = (await rowsOf("order.attachment.refused")).slice(before);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.changes).toMatchObject({ reasonCode: "document_not_found" });
      expect(JSON.stringify(row)).not.toContain(FILE_NAME);
    }
    expect(await linkCount(theirs)).toBe(0);
    expect(await linkCount(mine)).toBe(0);
  });

  it("refuses a document that is already attached, on the same order or another", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const first = await draftBy(support);
    const second = await draftBy(support);
    const id = await upload(support);
    expect((await attach(support, first.orderNo, id)).status).toBe(201);
    const before = (await rowsOf("order.attachment.refused")).length;
    for (const orderNo of [first.orderNo, second.orderNo]) {
      const res = await attach(support, orderNo, id);
      expect(res.status, res.text).toBe(409);
      expect(codeOf(res)).toBe("already_attached");
      expect(res.text).not.toContain(first.orderNo);
    }
    expect((await rowsOf("order.attachment.refused")).length).toBe(before + 2);
    expect(await linkCount(id)).toBe(1);
  });

  it("refuses the document an order was made from, and a void order", async () => {
    const { browser, id } = await h.fresh("po-boxed-so-0102.pdf", "SUPPORT");
    await h.decideWhatNeedsAPerson(browser, id);
    const fields = await h.fieldsOf(browser, id);
    expect(
      (await h.postConfirm(browser, id, fields.documentVersion)).status,
    ).toBe(200);
    const seed = orderSeedResponseSchema.parse(
      (await call(t, browser, "get", orderFromDocumentPath(id))).body,
    ).data;
    const made = await call(t, browser, "post", O, {
      csrf: true,
      body: {
        customerNo: "C-0036",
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
    expect(made.status, made.text).toBe(201);
    const fromPo = salesOrderResponseSchema.parse(made.body).data;
    const other = await draftBy(browser);
    const res = await attach(browser, other.orderNo, id);
    expect(res.status, res.text).toBe(409);
    expect(codeOf(res)).toBe("is_source");
    // The source stays one and an attachment is never added for it.
    expect(await linkCount(id)).toBe(0);

    // A void draft takes no file.
    const loose = await upload(browser);
    expect((await voidIt(browser, other)).status).toBe(200);
    const closed = await attach(browser, other.orderNo, loose);
    expect(closed.status).toBe(409);
    expect(codeOf(closed)).toBe("order_closed");
    expect((await voidIt(browser, fromPo)).status).toBe(200);
  });

  it("frees the files of a voided draft, with one audit row, so another order can take them", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const first = await draftBy(support);
    const second = await draftBy(support);
    const id = await upload(support);
    expect((await attach(support, first.orderNo, id)).status).toBe(201);
    expect((await voidIt(support, first)).status).toBe(200);
    expect(await linkCount(id)).toBe(0);
    const released = (await rowsOf("order.attachments-released")).filter(
      (e) => e.entityId === first.orderNo,
    );
    expect(released).toHaveLength(1);
    expect(released[0]?.changes).toEqual({ attachments: 1 });
    expect((await attach(support, second.orderNo, id)).status).toBe(201);
    // A draft with no file writes no release row.
    const bare = await draftBy(support);
    expect((await voidIt(support, bare)).status).toBe(200);
    expect(
      (await rowsOf("order.attachments-released")).filter(
        (e) => e.entityId === bare.orderNo,
      ),
    ).toHaveLength(0);
  });

  it("takes a file on a submitted order too", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    const submit = await call(
      t,
      support,
      "post",
      `${O}/${order.orderNo}/submit`,
      {
        csrf: true,
        body: { version: order.version },
      },
    );
    expect(submit.status, submit.text).toBe(200);
    const id = await upload(support);
    expect((await attach(support, order.orderNo, id)).status).toBe(201);
  });

  it("answers 404 for a sample and an unknown order, and 400 for a body that is not a document id", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const id = await upload(support);
    expect((await attach(support, "SO-0082", id)).status).toBe(404);
    expect((await attach(support, "SO-29990101-0001", id)).status).toBe(404);
    const order = await draftBy(support);
    const bad = await call(
      t,
      support,
      "post",
      orderAttachmentsPath(order.orderNo),
      {
        csrf: true,
        body: { documentId: "not-a-uuid" },
      },
    );
    expect(bad.status).toBe(400);
    expect(await listOf(support, "SO-0082")).toEqual([]);
    const unknown = await call(
      t,
      support,
      "get",
      orderAttachmentsPath("SO-29990101-0001"),
    );
    expect(unknown.status).toBe(404);
  });

  it("shows a deleted attached file as removed, with no name", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    const id = await upload(support);
    expect((await attach(support, order.orderNo, id)).status).toBe(201);
    expect(
      (await call(t, support, "delete", documentPath(id), { csrf: true }))
        .status,
    ).toBe(200);
    const [row] = await listOf(support, order.orderNo);
    expect(row).toMatchObject({
      state: "removed",
      mine: false,
      documentId: null,
      fileName: null,
    });
  });

  it("holds one winner when two requests attach one file to two orders at once", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const a = await draftBy(support);
    const b = await draftBy(support);
    const id = await upload(support);
    const [one, two] = await Promise.all([
      attach(support, a.orderNo, id),
      attach(support, b.orderNo, id),
    ]);
    expect([one.status, two.status].sort()).toEqual([201, 409]);
    expect(await linkCount(id)).toBe(1);
  });

  it("never fails with a 500 when a void and an attach meet on one draft", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    for (let round = 0; round < 3; round += 1) {
      const order = await draftBy(support);
      const id = await upload(support);
      const [added, voided] = await Promise.all([
        attach(support, order.orderNo, id),
        voidIt(support, order),
      ]);
      expect(voided.status, voided.text).toBe(200);
      expect([201, 409]).toContain(added.status);
      // Either the link was made and freed by the void, or it was refused: never a link on a void order.
      expect(await linkCount(id)).toBe(0);
    }
  });

  it("holds at most the cap for one order", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    for (let n = 0; n < ORDER_ATTACHMENTS_MAX; n += 1) {
      const id = await upload(support);
      expect((await attach(support, order.orderNo, id)).status).toBe(201);
    }
    const extra = await upload(support);
    const res = await attach(support, order.orderNo, extra);
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("too_many");
    const list: readonly OrderAttachment[] = await listOf(
      support,
      order.orderNo,
    );
    expect(list).toHaveLength(ORDER_ATTACHMENTS_MAX);
  }, 60_000);

  it("does not count a deleted upload toward the cap, and still lists it as removed", async () => {
    const support = await demoSignIn(t, "SUPPORT");
    const order = await draftBy(support);
    const ids: string[] = [];
    for (let n = 0; n < ORDER_ATTACHMENTS_MAX; n += 1) {
      const id = await upload(support);
      ids.push(id);
      expect((await attach(support, order.orderNo, id)).status).toBe(201);
    }
    const [first] = ids;
    if (first === undefined) throw new Error("no upload");
    expect(
      (await call(t, support, "delete", documentPath(first), { csrf: true }))
        .status,
    ).toBe(200);
    const extra = await upload(support);
    const res = await attach(support, order.orderNo, extra);
    expect(res.status, res.text).toBe(201);
    const list: readonly OrderAttachment[] = await listOf(
      support,
      order.orderNo,
    );
    expect(list).toHaveLength(ORDER_ATTACHMENTS_MAX + 1);
    expect(list.filter((row) => row.state === "removed")).toHaveLength(1);
  }, 90_000);
});
