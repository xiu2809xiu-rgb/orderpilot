import {
  documentConfirmationResponseSchema,
  documentConfirmedDataSchema,
  documentPath,
  documentReopenedDataSchema,
  documentTypePath,
  documentViewResponseSchema,
  orderAttachmentsPath,
  salesOrderResponseSchema,
  type DocumentConfirmation,
  type DomainEvent,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { EventDeliveryService } from "../../src/events/event-delivery.service.js";
import { EventHandlers } from "../../src/events/event-handlers.js";
import { OutboxRepository } from "../../src/events/outbox.repository.js";
import { DocumentRepository } from "../../src/modules/documents/document.repository.js";
import { PoMasterLists } from "../../src/modules/master-data/po-master-lists.js";
import { API, auditEvents, call, type Browser } from "../support/auth.js";
import { documentsHarness } from "../support/documents-review-harness.js";
import { getDocument, prismaOf } from "../support/documents.js";
import { door, stillWaits } from "../support/events.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// P-15 (ADR 0111): what a confirmed and a reopened document tell the other
// areas, from the press of the button to a handler. Synthetic data only: the
// demo documents of apps/web/public/demo-documents, read by the Mock AI.

const PO = "po-boxed-so-0102.pdf";
const PACKING_LIST = "pl-so-0041-mismatch.pdf";

describe("the events of a document", () => {
  let t: TestApp;
  const h = documentsHarness(() => t);
  const dataset = syntheticDataset();
  /** Everything the delivery has handed out, in the order it did. */
  const delivered: DomainEvent[] = [];

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      DOCUMENT_READ_ENABLED: "true",
      DOCUMENT_UPLOADS_PER_HOUR: "500",
      DOCUMENT_UPLOADS_PER_DAY: "5000",
    });
    const handlers = t.app.get(EventHandlers);
    const keep = (event: DomainEvent): Promise<void> => {
      delivered.push(event);
      return Promise.resolve();
    };
    handlers.register({
      name: "test.confirmed",
      event: "document.confirmed",
      handle: keep,
    });
    handlers.register({
      name: "test.reopened",
      event: "document.reopened",
      handle: keep,
    });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const answerOf = (res: { body: unknown }): DocumentConfirmation =>
    documentConfirmationResponseSchema.parse(res.body).data;
  const stored = (id: string) =>
    prismaOf(t).outboxEvent.findMany({
      where: { subjectType: "document", subjectId: id },
      orderBy: { sequence: "asc" },
    });
  const onlyEvent = async (id: string) => {
    const rows = await stored(id);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    if (!row) throw new Error("no event was stored");
    return row;
  };
  const auditRows = async (id: string, action: string) =>
    (await auditEvents(t)).filter(
      (e) => e.action === action && e.entityId === id,
    );
  const versionOf = async (b: Browser, id: string) =>
    documentViewResponseSchema.parse((await getDocument(t, b, id)).body).data
      .documentVersion;
  const deliver = () => t.app.get(EventDeliveryService).deliverDue();
  const deliveredOf = (id: string) =>
    delivered.filter((event) => event.subject.id === id);

  /** A demo document read and decided, one press before Confirm. */
  async function decided(file = PO) {
    const { browser, id } = await h.fresh(file);
    if (file === PACKING_LIST) await readAsItsType(browser, id);
    await h.decideWhatNeedsAPerson(browser, id);
    return { browser, id, version: await versionOf(browser, id) };
  }
  /** The fields of a packing list are read once a person has confirmed its type. */
  async function readAsItsType(b: Browser, id: string) {
    const res = await call(t, b, "put", documentTypePath(id), {
      csrf: true,
      body: { action: "confirm", documentVersion: await versionOf(b, id) },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await vi.waitFor(
      async () => {
        const view = await getDocument(t, b, id);
        expect(documentViewResponseSchema.parse(view.body).data).toMatchObject({
          status: "NEEDS_REVIEW",
          fieldsRead: true,
        });
      },
      { timeout: 25_000, interval: 150 },
    );
  }
  async function confirmed(file = PO) {
    const { browser, id, version } = await decided(file);
    const res = await h.postConfirm(browser, id, version);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return { browser, id, answer: answerOf(res) };
  }

  it("stores one event with a confirm: who, when, the audit row's trace, and the values the person stands behind", async () => {
    const { browser, id, answer } = await confirmed();
    const row = await onlyEvent(id);
    const [audit] = await auditRows(id, "document.confirmed");
    expect(row).toMatchObject({
      name: "document.confirmed",
      idempotencyKey: `document.confirmed:${id}:${String(answer.documentVersion)}`,
      actorUserId: browser.session.user.id,
      traceId: audit?.traceId,
      completedAt: null,
      deliveredAt: null,
    });
    const data = documentConfirmedDataSchema.parse(row.data);
    expect(data).toMatchObject({
      documentId: id,
      documentType: "CUSTOMER_PO",
      documentVersion: answer.documentVersion,
      confirmedAt: answer.confirmedAt,
      confirmedById: browser.session.user.id,
      orderNo: null,
      currency: "USD",
    });
    // The item of a line is master data's answer, which nobody has asked for yet.
    expect(data.lines).toEqual([
      {
        lineIndex: 0,
        partNumber: "LXZZ0137-BNNNG",
        itemNo: null,
        matchStatus: "UNMATCHED",
        quantity: "50",
        unitPrice: "14.25",
        amount: "712.50",
      },
      {
        lineIndex: 1,
        partNumber: "90ZZ0065-M01",
        itemNo: null,
        matchStatus: "UNMATCHED",
        quantity: "30",
        unitPrice: "238.32",
        amount: "7149.60",
      },
    ]);
    const { fields } = await h.fieldsOf(browser, id);
    expect(data.fields.map((f) => [f.id, f.finalValue])).toEqual(
      fields.map((f) => [f.id, f.review.finalValue]),
    );
  });

  it("finds the Business Central item of each line before a handler sees the event", async () => {
    const { id } = await confirmed();
    await deliver();
    const [event] = deliveredOf(id);
    const { lines } = documentConfirmedDataSchema.parse(event?.data);
    const itemOf = (partNumber: string) =>
      dataset.items.find((item) => item.partNumber === partNumber)?.no;
    expect(lines.map((l) => [l.itemNo, l.matchStatus])).toEqual([
      [itemOf("LXZZ0137-BNNNG"), "MATCHED"],
      [itemOf("90ZZ0065-M01"), "MATCHED"],
    ]);
    expect(lines.every((l) => l.itemNo !== null)).toBe(true);
    // The answer is kept with the event, so every handler reads the same one.
    const row = await onlyEvent(id);
    expect(documentConfirmedDataSchema.parse(row.data).lines).toEqual(lines);
    expect(row.deliveredAt).not.toBeNull();
  });

  it("publishes a confirm that was pressed twice once", async () => {
    const { browser, id, version } = await decided();
    const first = await h.postConfirm(browser, id, version);
    const again = await h.postConfirm(browser, id, version);
    expect([first.status, again.status]).toEqual([200, 200]);
    await onlyEvent(id);
  });

  it("publishes nothing for a confirm that is refused", async () => {
    const { browser, id } = await h.fresh(PO);
    const early = await h.postConfirm(
      browser,
      id,
      await versionOf(browser, id),
    );
    expect(early.status).toBe(409);
    await h.decideWhatNeedsAPerson(browser, id);
    const version = await versionOf(browser, id);
    const stale = await h.postConfirm(browser, id, version - 1);
    expect(stale.status).toBe(409);
    expect(await stored(id)).toEqual([]);
  });

  it("tells of a reopen, then of the next confirm with its new version, in that order", async () => {
    const { browser, id, answer } = await confirmed();
    const reopened = await h.postReopen(browser, id, answer.documentVersion);
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    // Undoing a confirm keeps what the person decided, so it can be confirmed as it is.
    const next = await h.postConfirm(
      browser,
      id,
      answerOf(reopened).documentVersion,
    );
    expect(next.status, JSON.stringify(next.body)).toBe(200);

    await deliver();
    const events = deliveredOf(id);
    expect(events.map((event) => event.name)).toEqual([
      "document.confirmed",
      "document.reopened",
      "document.confirmed",
    ]);
    const undone = documentReopenedDataSchema.parse(events[1]?.data);
    const [audit] = await auditRows(id, "document.reopened");
    expect(events[1]).toMatchObject({
      actorUserId: browser.session.user.id,
      traceId: audit?.traceId,
      occurredAt: undone.reopenedAt,
    });
    // It names the version whose results are out of date now, not the one it made.
    expect(undone).toMatchObject({
      documentId: id,
      documentType: "CUSTOMER_PO",
      documentVersion: answer.documentVersion,
      reopenedById: browser.session.user.id,
      orderNo: null,
    });
    const last = documentConfirmedDataSchema.parse(events[2]?.data);
    expect(last.documentVersion).toBe(answerOf(next).documentVersion);
    expect(last.documentVersion).toBeGreaterThan(undone.documentVersion);
  });

  it("names the order a document is attached to", async () => {
    const { browser, id, version } = await decided();
    const [customer] = dataset.customers;
    const [item] = dataset.items;
    const made = await call(t, browser, "post", `${API}/orders`, {
      csrf: true,
      body: {
        customerNo: customer?.no,
        externalDocumentNo: "PO-EVENT-1",
        orderDate: "2026-11-10",
        shipmentDate: null,
        prepaymentPercent: "0",
        lines: [{ itemNo: item?.no, quantity: "5", unitPrice: "12.50" }],
      },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { orderNo } = salesOrderResponseSchema.parse(made.body).data;
    const attached = await call(
      t,
      browser,
      "post",
      orderAttachmentsPath(orderNo),
      { csrf: true, body: { documentId: id } },
    );
    expect(attached.status, JSON.stringify(attached.body)).toBe(201);

    const res = await h.postConfirm(browser, id, version);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const undo = await h.postReopen(browser, id, answerOf(res).documentVersion);
    expect(undo.status, JSON.stringify(undo.body)).toBe(200);
    const [first, second] = await stored(id);
    expect(documentConfirmedDataSchema.parse(first?.data).orderNo).toBe(
      orderNo,
    );
    expect(documentReopenedDataSchema.parse(second?.data).orderNo).toBe(
      orderNo,
    );
  });

  it("gives a packing list no currency and no prices, because it prints none", async () => {
    const { id } = await confirmed(PACKING_LIST);
    const data = documentConfirmedDataSchema.parse((await onlyEvent(id)).data);
    expect(data).toMatchObject({
      documentType: "PACKING_LIST",
      currency: null,
    });
    expect(
      data.lines.map((l) => [l.partNumber, l.quantity, l.unitPrice, l.amount]),
    ).toEqual([
      ["TL-ZZ0217", "108", null, null],
      ["DS-2CDZZ0185-I", "4", null, null],
      ["TL-ZZ0230", "30", null, null],
    ]);
  });

  it("carries no value for a type whose fields nobody reads, whatever was read before the type changed", async () => {
    const { browser, id, version } = await decided();
    const changed = await call(t, browser, "put", documentTypePath(id), {
      csrf: true,
      body: { action: "change", type: "AWB", documentVersion: version },
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const res = await h.postConfirm(browser, id, await versionOf(browser, id));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(
      documentConfirmedDataSchema.parse((await onlyEvent(id)).data),
    ).toMatchObject({
      documentType: "AWB",
      currency: null,
      lines: [],
      fields: [],
    });
  });

  it("erases the events that hold a document's values with the document, and keeps the one that holds none", async () => {
    const { browser, id, answer } = await confirmed();
    await h.postReopen(browser, id, answer.documentVersion);
    const res = await call(t, browser, "delete", documentPath(id), {
      csrf: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await stored(id)).map((row) => row.name)).toEqual([
      "document.reopened",
    ]);
    // It can still be delivered: it needs nothing the document held.
    await deliver();
    expect(deliveredOf(id).map((event) => event.name)).toEqual([
      "document.reopened",
    ]);
  });

  it("deletes a document a handler is at work on after that handler, which may still take the document's lock", async () => {
    const { browser, id, answer } = await confirmed();
    await h.postReopen(browser, id, answer.documentVersion);
    const atWork = door();
    const goOn = door();
    let sawStatus: string | undefined;
    t.app.get(EventHandlers).register({
      name: "test.locks-the-document",
      event: "document.confirmed",
      handle: async (event) => {
        if (event.subject.id !== id) return;
        atWork.open();
        await goOn.opened;
        // With the locks taken the other way round, PostgreSQL would end one of the two here.
        const row = await t.app.get(DocumentRepository).lock(id);
        sawStatus = row?.status;
      },
    });
    const run = deliver();
    await atWork.opened;
    const deletion = call(t, browser, "delete", documentPath(id), {
      csrf: true,
    });
    expect(await stillWaits(deletion)).toBe(true);
    goOn.open();
    const [res] = await Promise.all([deletion, run]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(sawStatus).toBe("NEEDS_REVIEW");
    expect((await stored(id)).map((row) => row.name)).toEqual([
      "document.reopened",
    ]);
  });

  it("refuses the confirm itself when its event cannot be stored", async () => {
    const { browser, id, version } = await decided();
    vi.spyOn(t.app.get(OutboxRepository), "add").mockRejectedValueOnce(
      new Error("Synthetic: the event cannot be stored."),
    );
    const failed = await h.postConfirm(browser, id, version);
    expect(failed.status).toBe(500);
    expect(await versionOf(browser, id)).toBe(version);
    expect(await auditRows(id, "document.confirmed")).toEqual([]);
    expect(await stored(id)).toEqual([]);
    const again = await h.postConfirm(browser, id, version);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    await onlyEvent(id);
  });

  it("holds the event back while master data cannot answer, and hands it over once it can", async () => {
    // What the tests above left waiting goes out first, so the outage meets this event alone.
    await deliver();
    const { id } = await confirmed();
    vi.spyOn(t.app.get(PoMasterLists), "items").mockRejectedValueOnce(
      new Error("Synthetic: master data is down."),
    );
    await deliver();
    expect(deliveredOf(id)).toEqual([]);
    const waiting = await onlyEvent(id);
    expect(waiting).toMatchObject({
      attempts: 1,
      lastError: "Error",
      completedAt: null,
      deliveredAt: null,
    });
    // It is tried again in a minute. The test does not wait for that.
    await prismaOf(t).outboxEvent.update({
      where: { id: waiting.id },
      data: { nextAttemptAt: new Date(0) },
    });
    await deliver();
    expect(deliveredOf(id)).toHaveLength(1);
    const done = await onlyEvent(id);
    expect(done).toMatchObject({ attempts: 0, lastError: null });
    expect(done.deliveredAt).not.toBeNull();
  });
});
