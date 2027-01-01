import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SYNTHETIC_SOURCE,
  type DatasetSource,
} from "../../src/common/synthetic-source.js";
import type { DraftOrder } from "../../src/modules/drafts/domain/draft-order.js";
import { DraftOrderReader } from "../../src/modules/drafts/draft-order.reader.js";
import { OrdersService } from "../../src/modules/orders/orders.service.js";
import { WorkflowOrderStatusReader } from "../../src/modules/workflows/workflow-order-status-reader.js";
import { codeOf, startSendHarness } from "../support/drafts-send-harness.js";
import type { SendHarness } from "../support/drafts-send-harness.js";

/** Our number of twelve digits beside a PO number with a bank word: together they look like bank details. */
const named = <Order extends DraftOrder>(order: Order): Order => ({
  ...order,
  orderNo: "SO-20261225-0001",
  customerPoReference: "SWIFT-PO-7",
});

/** The real reader, for an order with those two numbers. */
class NamedOrderReader extends DraftOrderReader {
  override async read(...asked: Parameters<DraftOrderReader["read"]>) {
    return named(await super.read(...asked));
  }

  override async open(...asked: Parameters<DraftOrderReader["open"]>) {
    const order = await super.open(...asked);
    return order && named(order);
  }
}

describe("a message about an order whose own numbers look like bank details", () => {
  let h: SendHarness;

  beforeAll(async () => {
    h = await startSendHarness({
      override: (builder) =>
        builder.overrideProvider(DraftOrderReader).useFactory({
          factory: (
            orders: OrdersService,
            workflow: WorkflowOrderStatusReader,
            samples: DatasetSource,
          ) => new NamedOrderReader(orders, workflow, samples),
          inject: [OrdersService, WorkflowOrderStatusReader, SYNTHETIC_SOURCE],
        }),
    });
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("is written by the AI, edited by a person and sent", async () => {
    const draft = await h.createDraft({ mode: "ai" });
    expect(draft.body).toContain("SWIFT-PO-7 (our reference SO-20261225-0001)");
    const edited = await h.patch(draft.id, {
      version: 1,
      body: draft.body.replace("Hello,", "Good morning,"),
    });
    expect(edited.status, edited.text).toBe(200);
    const sent = await h.send(draft.id, { version: 2 });
    expect(sent.status, sent.text).toBe(200);
    expect(h.stub.connections).toBe(1);
  });

  it("still carries no bank detail of somebody else", async () => {
    const draft = await h.createDraft();
    const res = await h.patch(draft.id, {
      version: 1,
      body: `${draft.body}\nOur bank number is 123456789012.`,
    });
    expect(res.status).toBe(422);
    expect(codeOf(res.body)).toBe("DRAFT_CONTENT_REFUSED");
  });
});
