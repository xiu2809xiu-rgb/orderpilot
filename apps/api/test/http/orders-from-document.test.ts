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
// A sample order of the synthetic set: it was never made from a document.
const SAMPLE_ORDER = "SO-0082";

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
    // Another person uploading the same bytes gets file_ordered, not the old
    // duplicate 409: the file rule comes first on purpose (see admit()), and the
    // PO rule would also fire for this customer and number.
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
    it("refuses Warehouse and System admin with 403 and leaves no audit row that names the document and no change to it", async () => {
      const { id } = await confirmed();
      const rowBefore = await prismaOf(t).document.findUniqueOrThrow({
        where: { id },
      });
      const eventsBefore = (await auditEvents(t)).length;
      for (const role of ["WAREHOUSE", "SYSTEM_ADMIN"] as const) {
        const other = await demoSignIn(t, role);
        const res = await call(t, other, "get", orderFromDocumentPath(id));
        expect(res.status, role).toBe(403);
      }
      // The documents gate would write its own refusal row for this document if
      // it were reached, so a row of any kind naming the id proves a read.
      const written = (await auditEvents(t)).slice(eventsBefore);
      expect(written.length).toBeGreaterThan(0);
      expect(
        written.filter(
          (e) => e.entityId === id || JSON.stringify(e.changes).includes(id),
        ),
      ).toEqual([]);
      expect(
        await prismaOf(t).document.findUniqueOrThrow({ where: { id } }),
      ).toEqual(rowBefore);
    });

    it("answers 401 without a session and 404 outside the document's scope, and 200 to its owner", async () => {
      const { browser, id } = await confirmed();
      const anon = await call(t, null, "get", orderFromDocumentPath(id));
      expect(anon.status).toBe(401);
      const pm = await demoSignIn(t, "PRODUCT_MANAGER");
      const notMine = await call(t, pm, "get", orderFromDocumentPath(id));
      expect(notMine.status).toBe(404);
      const support = await demoSignIn(t, "SUPPORT");
      expect(
        (await call(t, support, "get", orderFromDocumentPath(id))).status,
      ).toBe(404);
      expect(
        (await call(t, browser, "get", orderFromDocumentPath(id))).status,
      ).toBe(200);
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
        orderSourceDocumentPath(SAMPLE_ORDER),
      );
      expect(sample.status, sample.text).toBe(200);
      expect(orderSourceResponseSchema.parse(sample.body).data).toBeNull();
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

  describe("a void of an order made from a document", () => {
    const voidBody = (version: number | null) => {
      if (version === null) throw new Error("a draft has a version");
      return { csrf: true as const, body: { version, reason: "Test void" } };
    };
    const docRow = (id: string) =>
      prismaOf(t).document.findUniqueOrThrow({ where: { id } });
    const releasedRows = async (id: string) =>
      (await rowsOf("document.order-released")).filter(
        (e) => e.entityId === id,
      );

    it("lets a second Support user void it, releases the document, and audits who voided", async () => {
      const { browser, id } = await confirmed();
      const order = await saved(browser, bodyFrom(await seedOf(browser, id)));
      const ordered = await docRow(id);
      expect(ordered.orderNo).toBe(order.orderNo);
      const other = await demoSignIn(t, "SUPPORT");
      const res = await call(
        t,
        other,
        "post",
        `${O}/${order.orderNo}/void`,
        voidBody(order.version),
      );
      expect(res.status, res.text).toBe(200);
      const after = await docRow(id);
      expect(after.orderNo).toBeNull();
      expect(after.version).toBe(ordered.version + 1);
      const rows = await releasedRows(id);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.actor).toMatchObject({
        kind: "user",
        userId: other.session.user.id,
      });
      // Demo accounts of one role share a user id, so the row cannot tell the
      // two people apart by id; the other sign-in's own scope is proved here.
      expect(
        (await call(t, other, "get", orderFromDocumentPath(id))).status,
      ).toBe(404);
      expect(rows[0]?.actor).toMatchObject({ role: "SUPPORT" });
      expect(rows[0]?.changes).toMatchObject({ orderNo: order.orderNo });
    });

    it("releases nothing and writes no release row when the guarded void misses after the document was locked", async () => {
      const { browser, id } = await confirmed();
      const order = await saved(browser, bodyFrom(await seedOf(browser, id)));
      const ordered = await docRow(id);
      // Hold the document's row, send the void (it passes its version check and
      // waits at the lock), then move the order's version and let go: the void
      // then misses its guard after it took the document.
      let locked!: () => void;
      let letGo!: () => void;
      const hasLock = new Promise<void>((resolve) => (locked = resolve));
      const gate = new Promise<void>((resolve) => (letGo = resolve));
      const holder = prismaOf(t).$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${id}::uuid FOR UPDATE`;
          locked();
          await gate;
          await tx.$executeRaw`UPDATE "SalesOrder" SET version = version + 1 WHERE "orderNo" = ${order.orderNo}`;
        },
        { timeout: 30_000 },
      );
      await hasLock;
      const voiding = call(
        t,
        browser,
        "post",
        `${O}/${order.orderNo}/void`,
        voidBody(order.version),
      ).then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 600));
      letGo();
      await holder;
      const res = await voiding;
      expect(res.status, res.text).toBe(409);
      const after = await docRow(id);
      expect(after.orderNo).toBe(order.orderNo);
      expect(after.version).toBe(ordered.version);
      expect(await releasedRows(id)).toEqual([]);
      const row = await prismaOf(t).salesOrder.findUniqueOrThrow({
        where: { orderNo: order.orderNo },
      });
      expect(row.captureState).toBe("DRAFT");
      expect(
        (await rowsOf("order.voided")).filter(
          (e) => e.entityId === order.orderNo,
        ),
      ).toEqual([]);
    });

    it("never holds the audit chain while it waits for the order row, so an update that holds the row and wants the chain cannot deadlock with it", async () => {
      const { browser, id } = await confirmed();
      const order = await saved(browser, bodyFrom(await seedOf(browser, id)));
      // What update does: hold the order row, then ask for the audit chain's
      // advisory lock (the key is the audit repository's own constant).
      let holding!: () => void;
      let wantChain!: () => void;
      const hasRow = new Promise<void>((resolve) => (holding = resolve));
      const gate = new Promise<void>((resolve) => (wantChain = resolve));
      const updater = prismaOf(t).$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "orderNo" FROM "SalesOrder" WHERE "orderNo" = ${order.orderNo} FOR UPDATE`;
          holding();
          await gate;
          await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(${7_340_289_113_070_251n})`;
        },
        { timeout: 30_000 },
      );
      await hasRow;
      const voiding = call(
        t,
        browser,
        "post",
        `${O}/${order.orderNo}/void`,
        voidBody(order.version),
      ).then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 600));
      wantChain();
      await expect(updater).resolves.toBeUndefined();
      const res = await voiding;
      expect(res.status, res.text).toBe(200);
      expect((await docRow(id)).orderNo).toBeNull();
    });

    it("answers 2xx or 409, never 500, when a PATCH and a void of one draft are sent together", async () => {
      for (let round = 0; round < 4; round += 1) {
        const { browser, id } = await confirmed();
        const order = await saved(browser, bodyFrom(await seedOf(browser, id)));
        const [patch, voided] = await Promise.all([
          call(t, browser, "patch", `${O}/${order.orderNo}`, {
            csrf: true,
            body: { version: order.version, prepaymentPercent: "5" },
          }),
          call(
            t,
            browser,
            "post",
            `${O}/${order.orderNo}/void`,
            voidBody(order.version),
          ),
        ]);
        for (const res of [patch, voided]) {
          expect([200, 201, 409], res.text).toContain(res.status);
        }
        const row = await prismaOf(t).salesOrder.findUniqueOrThrow({
          where: { orderNo: order.orderNo },
        });
        const doc = await docRow(id);
        if (voided.status === 200) {
          expect(row.captureState).toBe("VOID");
          expect(doc.orderNo).toBeNull();
          expect(await releasedRows(id)).toHaveLength(1);
        } else {
          expect(patch.status).toBe(200);
          expect(row.captureState).toBe("DRAFT");
          expect(doc.orderNo).toBe(order.orderNo);
          expect(await releasedRows(id)).toEqual([]);
          // One live order per file: free it for the next round.
          const fresh = await call(t, browser, "get", `${O}/${order.orderNo}`);
          const current = salesOrderResponseSchema.parse(fresh.body).data;
          const cleared = await call(
            t,
            browser,
            "post",
            `${O}/${order.orderNo}/void`,
            voidBody(current.version),
          );
          expect(cleared.status, cleared.text).toBe(200);
        }
      }
    });
  });

  describe("a save with a document that is not the caller's", () => {
    it("answers 404 for another person's confirmed document and changes nothing", async () => {
      const { browser, id } = await confirmed();
      const body = bodyFrom(await seedOf(browser, id));
      const before = await prismaOf(t).document.findUniqueOrThrow({
        where: { id },
      });
      const orders = await prismaOf(t).salesOrder.count();
      const eventsBefore = (await auditEvents(t)).length;
      const stranger = await demoSignIn(t, "SUPPORT");
      const res = await save(stranger, body);
      expect(res.status, res.text).toBe(404);
      expect(await prismaOf(t).salesOrder.count()).toBe(orders);
      expect(
        await prismaOf(t).document.findUniqueOrThrow({ where: { id } }),
      ).toEqual(before);
      expect(before.orderNo).toBeNull();
      const written = (await auditEvents(t))
        .slice(eventsBefore)
        .map((e) => e.action);
      expect(written).not.toContain("order.created");
      expect(written).not.toContain("document.ordered");
    });

    it("answers 404 for a document that was deleted, and makes no order", async () => {
      const { browser, id } = await confirmed();
      const body = bodyFrom(await seedOf(browser, id));
      const current = await h.fieldsOf(browser, id);
      const reopen = await h.postReopen(browser, id, current.documentVersion);
      expect(reopen.status, reopen.text).toBe(200);
      const del = await call(t, browser, "delete", documentPath(id), {
        csrf: true,
      });
      expect(del.status, del.text).toBeLessThan(300);
      const orders = await prismaOf(t).salesOrder.count();
      const eventsBefore = (await auditEvents(t)).length;
      const res = await save(browser, body);
      expect(res.status, res.text).toBe(404);
      expect(await prismaOf(t).salesOrder.count()).toBe(orders);
      const written = (await auditEvents(t))
        .slice(eventsBefore)
        .map((e) => e.action);
      expect(written).not.toContain("order.created");
      expect(written).not.toContain("document.ordered");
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
    const sourceOf = async () => {
      const row = await prismaOf(t).salesOrder.findUniqueOrThrow({
        where: { orderNo: order.orderNo },
      });
      return {
        sourceDocumentId: row.sourceDocumentId,
        sourceFileSha256: row.sourceFileSha256,
        sourceConfirmedById: row.sourceConfirmedById,
        sourceConfirmedAt: row.sourceConfirmedAt,
      };
    };
    const sourceBefore = await sourceOf();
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
    expect(row.poVersionNo).toBe(2);
    expect(await sourceOf()).toEqual(sourceBefore);
    expect(sourceBefore.sourceDocumentId).toBe(id);
    expect((await documentOf(browser, id)).orderNo).toBe(order.orderNo);
  });
});
