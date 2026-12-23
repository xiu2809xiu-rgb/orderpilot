import {
  documentConfirmationResponseSchema,
  documentFieldsResponseSchema,
  documentFieldsPath,
  documentPath,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  orderFromDocumentPath,
  orderSeedResponseSchema,
  orderSourceDocumentPath,
  orderSourceResponseSchema,
  salesOrderResponseSchema,
  type OrderSeed,
  type Role,
} from "@orderpilot/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { getDocument, prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import { documentsHarness } from "../support/documents-review-harness.js";

// Synthetic data only: po-boxed-so-0102.pdf prints the customer's name and no
// Business Central number, so the person picks the customer (C-0036 is offered).

const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};
const PO = "po-boxed-so-0102.pdf";
const PO_NUMBER = "PO-IN-4807";
const CUSTOMER = "C-0036";
const O = "/api/v1/orders";

describe("an order made from a confirmed customer PO", () => {
  let t: TestApp;
  const h = documentsHarness(() => t);
  const made: { browser: Browser; orderNo: string }[] = [];

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });
  // The PO number and the file are one live order each: every test leaves none, so the next can save again.
  afterEach(async () => {
    for (const { browser, orderNo } of made.splice(0)) {
      const res = await call(t, browser, "get", `${O}/${orderNo}`);
      const order = salesOrderResponseSchema.parse(res.body).data;
      if (order.captureState === "draft")
        await call(t, browser, "post", `${O}/${orderNo}/void`, {
          csrf: true,
          body: { version: order.version, reason: "Test clean-up" },
        });
    }
  });

  /** A new visitor with the PO read, decided and confirmed. */
  async function confirmed(role: Role = "SUPPORT") {
    const { browser, id } = await h.fresh(PO, role);
    await h.decideWhatNeedsAPerson(browser, id);
    const fields = await h.fieldsOf(browser, id);
    const res = await h.postConfirm(browser, id, fields.documentVersion);
    expect(res.status, res.text).toBe(200);
    documentConfirmationResponseSchema.parse(res.body);
    return { browser, id };
  }

  const seedOf = async (browser: Browser, id: string): Promise<OrderSeed> => {
    const res = await call(t, browser, "get", orderFromDocumentPath(id));
    expect(res.status, res.text).toBe(200);
    return orderSeedResponseSchema.parse(res.body).data;
  };

  /** The body the form would send: the person picked the customer, the seed's matched items are kept. */
  const bodyFrom = (seed: OrderSeed, over: Record<string, unknown> = {}) => ({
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
    ...over,
  });

  const save = (browser: Browser, body: object) =>
    call(t, browser, "post", O, { csrf: true, body });

  async function saved(browser: Browser, body: object) {
    const res = await save(browser, body);
    expect(res.status, res.text).toBe(201);
    const order = salesOrderResponseSchema.parse(res.body).data;
    made.push({ browser, orderNo: order.orderNo });
    return order;
  }

  const codeOf = (res: { body: unknown }) =>
    errorEnvelopeSchema
      .parse(res.body)
      .error.details?.find((d) => d.path === "document")?.message;
  const existingOf = (res: { body: unknown }) =>
    errorEnvelopeSchema
      .parse(res.body)
      .error.details?.find((d) => d.path === "existingOrderNo")?.message;
  const rowsOf = async (action: string) =>
    (await auditEvents(t)).filter((e) => e.action === action);
  const documentOf = async (b: Browser, id: string) =>
    documentViewResponseSchema.parse((await getDocument(t, b, id)).body).data;

  it("seeds from the confirmed values: the customer is only offered, both items match on part number", async () => {
    const { browser, id } = await confirmed();
    const seed = await seedOf(browser, id);
    expect(seed).toMatchObject({
      externalDocumentNo: PO_NUMBER,
      blocked: false,
      customer: { matchedNo: null, matchedOn: null },
      document: { warnings: [], confirmedByName: expect.any(String) },
    });
    expect(seed.customer.possibleMatches.map((m) => m.no)).toContain(CUSTOMER);
    expect(seed.lines).toHaveLength(2);
    for (const line of seed.lines) {
      expect(line.item.matchedOn).toBe("part_number");
      expect(line.item.matchedNo).not.toBeNull();
      expect(line.problems).toEqual([]);
    }
    expect((await rowsOf("order.create.refused")).length).toBe(0);
  });

  it("saves the draft, closes the document, and audits both", async () => {
    const { browser, id } = await confirmed();
    const seed = await seedOf(browser, id);
    const order = await saved(browser, bodyFrom(seed));
    expect(order).toMatchObject({
      captureState: "draft",
      externalDocumentNo: PO_NUMBER,
      customerNo: CUSTOMER,
    });

    expect((await documentOf(browser, id)).orderNo).toBe(order.orderNo);
    const fields = await call(t, browser, "get", documentFieldsPath(id));
    expect(documentFieldsResponseSchema.parse(fields.body).data.orderNo).toBe(
      order.orderNo,
    );

    const created = (await rowsOf("order.created")).find(
      (e) => e.entityId === order.orderNo,
    );
    expect(created?.changes).toMatchObject({
      sourceDocumentId: id,
      documentVersion: seed.document.version,
      // The PO prints a name and no number, so the person picked the customer.
      customerMatched: false,
      linesMatched: 2,
      warningsChecked: "",
    });
    const ordered = (await rowsOf("document.ordered")).find(
      (e) => e.entityId === id,
    );
    expect(ordered?.changes).toMatchObject({
      orderNo: order.orderNo,
      documentVersion: seed.document.version + 1,
    });
    expect(JSON.stringify(created?.changes)).not.toMatch(/\d+\.\d{2}/);

    const row = await prismaOf(t).salesOrder.findUniqueOrThrow({
      where: { orderNo: order.orderNo },
    });
    expect(row.sourceDocumentId).toBe(id);
    expect(row.sourceConfirmedById).toBe(browser.session.user.id);
  });

  it("closes Reopen and Delete while the order stands", async () => {
    const { browser, id } = await confirmed();
    const seed = await seedOf(browser, id);
    await saved(browser, bodyFrom(seed));
    const current = await h.fieldsOf(browser, id);
    const reopen = await h.postReopen(browser, id, current.documentVersion);
    expect(reopen.status).toBe(409);
    expect(codeOf(reopen)).toBe("order_made");
    const del = await call(t, browser, "delete", documentPath(id), {
      csrf: true,
    });
    expect(del.status).toBe(409);
    expect((await documentOf(browser, id)).status).toBe("CONFIRMED");
  });

  it("refuses a second save from the same document with order_made, audited once, with no PO number in the words", async () => {
    const { browser, id } = await confirmed();
    const seed = await seedOf(browser, id);
    const first = await saved(browser, bodyFrom(seed));
    const before = (await rowsOf("order.create.refused")).length;
    const again = await save(browser, bodyFrom(seed));
    expect(again.status).toBe(409);
    expect(codeOf(again)).toBe("order_made");
    expect(existingOf(again)).toBe(first.orderNo);
    expect(JSON.stringify(again.body)).not.toContain(PO_NUMBER);
    const rows = await rowsOf("order.create.refused");
    expect(rows.length).toBe(before + 1);
    expect(rows.at(-1)?.changes).toMatchObject({
      reasonCode: "order_made",
      route: "create",
      sourceDocumentId: id,
    });
    const seedAgain = await call(t, browser, "get", orderFromDocumentPath(id));
    expect(seedAgain.status).toBe(409);
    expect(codeOf(seedAgain)).toBe("order_made");
    expect(existingOf(seedAgain)).toBe(first.orderNo);
    expect(
      (await rowsOf("order.create.refused")).at(-1)?.changes,
    ).toMatchObject({ route: "seed" });
  });

  it("gives one 201 and one 409 order_made for two simultaneous saves", async () => {
    const { browser, id } = await confirmed();
    const body = bodyFrom(await seedOf(browser, id));
    const [a, b] = await Promise.all([
      save(browser, body),
      save(browser, body),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const won = a.status === 201 ? a : b;
    const lost = a.status === 201 ? b : a;
    made.push({
      browser,
      orderNo: salesOrderResponseSchema.parse(won.body).data.orderNo,
    });
    expect(codeOf(lost)).toBe("order_made");
    expect(
      await prismaOf(t).salesOrder.count({ where: { sourceDocumentId: id } }),
    ).toBe(1);
  });

  it("refuses the same file uploaded again while the first draft lives, and lets it make an order once that draft is void", async () => {
    const first = await confirmed();
    const seedOne = await seedOf(first.browser, first.id);
    const order = await saved(first.browser, bodyFrom(seedOne));

    const second = await confirmed();
    const seedTwo = await seedOf(second.browser, second.id);
    const refused = await save(second.browser, bodyFrom(seedTwo));
    expect(refused.status).toBe(409);
    expect(existingOf(refused)).toBe(order.orderNo);
    expect(JSON.stringify(refused.body)).not.toContain(PO_NUMBER);
    // The file rule is one live order per file; the PO rule would also fire for this customer, and the file rule comes first.
    expect(codeOf(refused)).toBe("file_ordered");

    const voided = await call(
      t,
      first.browser,
      "post",
      `${O}/${order.orderNo}/void`,
      {
        csrf: true,
        body: { version: order.version, reason: "Wrong customer" },
      },
    );
    expect(voided.status, voided.text).toBe(200);
    // The void gave the first document back: it can be corrected, and it can make a new order.
    expect((await documentOf(first.browser, first.id)).orderNo).toBeNull();
    expect(
      (await rowsOf("document.order-released")).some(
        (e) => e.entityId === first.id,
      ),
    ).toBe(true);
    const again = await saved(
      first.browser,
      bodyFrom(await seedOf(first.browser, first.id)),
    );
    expect(again.orderNo).not.toBe(order.orderNo);
    // A voided order keeps how it was first made.
    const old = await prismaOf(t).salesOrder.findUniqueOrThrow({
      where: { orderNo: order.orderNo },
    });
    expect(old.sourceDocumentId).toBe(first.id);
    // The other visitor's document is still free of an order.
    expect((await documentOf(second.browser, second.id)).orderNo).toBeNull();
  });

  it("refuses a stale version, a changed PO number and a PATCH of the PO number", async () => {
    const { browser, id } = await confirmed();
    const seed = await seedOf(browser, id);
    const stale = await save(
      browser,
      bodyFrom(seed, {
        sourceDocument: {
          id,
          version: seed.document.version - 1,
          warningsChecked: [],
        },
      }),
    );
    expect(stale.status).toBe(409);
    expect(codeOf(stale)).toBe("stale");

    const differs = await save(
      browser,
      bodyFrom(seed, { externalDocumentNo: "PO-OTHER-1" }),
    );
    expect(differs.status).toBe(400);
    const error = errorEnvelopeSchema.parse(differs.body).error;
    expect(error.details?.[0]?.path).toBe("externalDocumentNo");
    expect(JSON.stringify(error)).not.toContain(PO_NUMBER);
    expect((await documentOf(browser, id)).orderNo).toBeNull();

    const order = await saved(browser, bodyFrom(seed));
    const patch = await call(t, browser, "patch", `${O}/${order.orderNo}`, {
      csrf: true,
      body: { version: order.version, externalDocumentNo: "PO-OTHER-2" },
    });
    expect(patch.status).toBe(400);
    expect(errorEnvelopeSchema.parse(patch.body).error.details?.[0]?.path).toBe(
      "externalDocumentNo",
    );
    const kept = await call(t, browser, "patch", `${O}/${order.orderNo}`, {
      csrf: true,
      body: {
        version: order.version,
        externalDocumentNo: PO_NUMBER.toLowerCase(),
      },
    });
    expect(kept.status, kept.text).toBe(200);
  });

  it("refuses a document that is not confirmed yet", async () => {
    const { browser, id } = await h.fresh(PO);
    const res = await call(t, browser, "get", orderFromDocumentPath(id));
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("not_confirmed");
    expect(
      (await rowsOf("order.create.refused")).at(-1)?.changes,
    ).toMatchObject({
      reasonCode: "not_confirmed",
      route: "seed",
    });
  });

  describe("who may ask, and what each routes answers", () => {
    it("refuses a role without orders.create before it reads any document (403), and a person outside the document's scope (404)", async () => {
      const { browser, id } = await confirmed();
      const before = (await auditEvents(t)).length;
      for (const role of ["WAREHOUSE", "AUDITOR"] as const) {
        const other = await demoSignIn(t, role);
        const res = await call(t, other, "get", orderFromDocumentPath(id));
        expect(res.status, role).toBe(403);
      }
      const anon = await call(t, null, "get", orderFromDocumentPath(id));
      expect(anon.status).toBe(401);
      const pm = await demoSignIn(t, "PRODUCT_MANAGER");
      const notMine = await call(t, pm, "get", orderFromDocumentPath(id));
      expect(notMine.status).toBe(404);
      const support = await demoSignIn(t, "SUPPORT");
      expect(
        (await call(t, support, "get", orderFromDocumentPath(id))).status,
      ).toBe(404);
      // Still the owner's own.
      expect(
        (await call(t, browser, "get", orderFromDocumentPath(id))).status,
      ).toBe(200);
      expect((await auditEvents(t)).length).toBeGreaterThan(before);
      expect(
        (await rowsOf("order.create.refused")).filter((e) => e.entityId === id),
      ).toEqual([]);
    });

    it("takes the seed path for a document id and never as an order number, and parses the id as a uuid", async () => {
      const { browser } = await confirmed();
      const unknown = await call(
        t,
        browser,
        "get",
        orderFromDocumentPath("0198f2c8-0000-7000-8000-000000000000"),
      );
      expect(unknown.status).toBe(404);
      expect(errorEnvelopeSchema.parse(unknown.body).error.message).toContain(
        "Document",
      );
      const notUuid = await call(
        t,
        browser,
        "get",
        orderFromDocumentPath("SO-20261201-0001"),
      );
      expect(notUuid.status).toBe(400);
    });

    it("reads where an order came from: the uploader, another Support user, a typed order, a sample and an unknown number", async () => {
      const { browser, id } = await confirmed();
      const seed = await seedOf(browser, id);
      const order = await saved(browser, bodyFrom(seed));

      const mine = await call(
        t,
        browser,
        "get",
        orderSourceDocumentPath(order.orderNo),
      );
      expect(mine.status, mine.text).toBe(200);
      expect(orderSourceResponseSchema.parse(mine.body).data).toMatchObject({
        mine: true,
        documentId: id,
        fileName: expect.any(String),
        confirmedByYou: true,
      });

      const other = await demoSignIn(t, "SUPPORT");
      const theirs = await call(
        t,
        other,
        "get",
        orderSourceDocumentPath(order.orderNo),
      );
      expect(theirs.status).toBe(200);
      const read = orderSourceResponseSchema.parse(theirs.body).data;
      expect(read).toMatchObject({
        mine: false,
        documentId: null,
        fileName: null,
        confirmedByYou: false,
      });
      expect(JSON.stringify(theirs.body)).not.toContain(
        browser.session.user.id,
      );

      const typed = await call(t, browser, "post", O, {
        csrf: true,
        body: {
          customerNo: CUSTOMER,
          externalDocumentNo: "PO-TYPED-1",
          orderDate: "2026-12-01",
          shipmentDate: null,
          prepaymentPercent: "0",
          lines: [
            {
              itemNo: seed.lines[0]?.item.matchedNo ?? "",
              quantity: "1",
              unitPrice: "1.00",
            },
          ],
        },
      });
      expect(typed.status, typed.text).toBe(201);
      const typedNo = salesOrderResponseSchema.parse(typed.body).data.orderNo;
      made.push({ browser, orderNo: typedNo });
      const none = await call(
        t,
        browser,
        "get",
        orderSourceDocumentPath(typedNo),
      );
      expect(none.status).toBe(200);
      expect(orderSourceResponseSchema.parse(none.body).data).toBeNull();

      const sample = await call(
        t,
        browser,
        "get",
        orderSourceDocumentPath("SO-0102"),
      );
      expect([200, 404]).toContain(sample.status);
      const unknown = await call(
        t,
        browser,
        "get",
        orderSourceDocumentPath("SO-20260101-9999"),
      );
      expect(unknown.status).toBe(404);
      const detail = await call(t, browser, "get", `${O}/SO-20260101-9999`);
      expect(detail.status).toBe(404);
      expect(
        await call(t, null, "get", orderSourceDocumentPath(order.orderNo)),
      ).toMatchObject({ status: 401 });
    });
  });

  it("starts with both part numbers and the customer's name resolving as the design needs", async () => {
    const { browser, id } = await confirmed();
    const seed = await seedOf(browser, id);
    expect(seed.lines.map((l) => l.item.matchedOn)).toEqual([
      "part_number",
      "part_number",
    ]);
    expect(seed.customer.possibleMatches[0]).toMatchObject({
      no: CUSTOMER,
      basis: "name",
    });
  });

  // Last: a submitted order cannot be voided, so it keeps its PO number and file for the rest of the run.
  it("keeps its source columns through a PO revision of the submitted order", async () => {
    const { browser, id } = await confirmed();
    const seed = await seedOf(browser, id);
    const order = await saved(browser, bodyFrom(seed));
    const submit = await call(
      t,
      browser,
      "post",
      `${O}/${order.orderNo}/submit`,
      {
        csrf: true,
        body: { version: order.version },
      },
    );
    expect(submit.status, submit.text).toBe(200);
    const revise = await call(
      t,
      browser,
      "post",
      `${O}/${order.orderNo}/po-versions`,
      {
        csrf: true,
        body: {
          ...bodyFrom(seed, { prepaymentPercent: "10" }),
          sourceDocument: undefined,
          confirmed: true,
          expectedPoVersionNo: 1,
        },
      },
    );
    expect(revise.status, revise.text).toBe(201);
    const row = await prismaOf(t).salesOrder.findUniqueOrThrow({
      where: { orderNo: order.orderNo },
    });
    expect(row.sourceDocumentId).toBe(id);
    expect(row.poVersionNo).toBe(2);
  });
});
