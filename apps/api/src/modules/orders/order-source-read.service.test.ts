import { describe, expect, it } from "vitest";
import { NotFoundError } from "../../common/domain-error.js";
import type { DocumentOrderSource } from "../documents/document-order-source.service.js";
import { SalesOrder } from "./domain/sales-order.js";
import { OrderSourceReadService } from "./order-source-read.service.js";
import type { OrdersService } from "./orders.service.js";
import type { SalesOrderRepository } from "./sales-order.repository.js";

const viewer = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "support@example.test",
  displayName: "Synthetic Support",
  role: "SUPPORT",
} as const;
const caller = { demo: false, sessionId: "s" };
const CONFIRMER = "00000000-0000-4000-8000-000000000001";

function order(withSource: boolean): SalesOrder {
  return new SalesOrder({
    orderNo: "SO-20261201-0001",
    navisionNo: null,
    captureState: "draft",
    customerNo: "C-0001",
    externalDocumentNo: "PO-77",
    orderDate: "2026-12-01",
    shipmentDate: null,
    currencyCode: "USD",
    prepaymentPercent: "0.00",
    createdBy: viewer.id,
    source: withSource
      ? {
          documentId: "00000000-0000-4000-8000-0000000000d1",
          fileSha256: "a".repeat(64),
          confirmedById: CONFIRMER,
          confirmedAt: new Date("2026-12-01T03:00:00.000Z"),
        }
      : null,
    lines: [
      {
        lineNo: 1,
        itemNo: "I-0001",
        description: "Item",
        quantity: "1",
        unitPrice: "2.00",
        qtyToShip: "1",
      },
    ],
  });
}

function build(
  stored: SalesOrder | null,
  described: { exists: boolean; mine: boolean; fileName: string | null },
  known = true,
) {
  return new OrderSourceReadService(
    {
      findByNo: () => Promise.resolve(stored),
    } as unknown as SalesOrderRepository,
    {
      describe: () => Promise.resolve(described),
    } as unknown as DocumentOrderSource,
    {
      one: () =>
        known
          ? Promise.resolve({})
          : Promise.reject(new NotFoundError("Order")),
    } as unknown as OrdersService,
  );
}

describe("OrderSourceReadService", () => {
  it("gives the owner the document and file name, and says if they confirmed it", async () => {
    const read = await build(order(true), {
      exists: true,
      mine: true,
      fileName: "po.pdf",
    }).read("SO-20261201-0001", viewer, caller);
    expect(read).toEqual({
      mine: true,
      documentId: "00000000-0000-4000-8000-0000000000d1",
      fileName: "po.pdf",
      confirmedAt: "2026-12-01T03:00:00.000Z",
      confirmedByYou: true,
    });
  });

  it("gives anyone else only that it was made from a customer PO", async () => {
    const read = await build(order(true), {
      exists: true,
      mine: false,
      fileName: null,
    }).read("SO-20261201-0001", viewer, caller);
    expect(read).toMatchObject({
      mine: false,
      documentId: null,
      fileName: null,
      confirmedByYou: false,
    });
    expect(JSON.stringify(read)).not.toContain(CONFIRMER);
  });

  it("treats an erased document as not mine", async () => {
    const read = await build(order(true), {
      exists: false,
      mine: false,
      fileName: null,
    }).read("SO-20261201-0001", viewer, caller);
    expect(read).toMatchObject({ mine: false, documentId: null });
  });

  it("is null for an order typed in, and for a sample", async () => {
    const none = { exists: false, mine: false, fileName: null };
    expect(
      await build(order(false), none).read("SO-20261201-0001", viewer, caller),
    ).toBeNull();
    expect(
      await build(null, none).read("SO-20260101-0001", viewer, caller),
    ).toBeNull();
  });

  it("is a 404 for an unknown order", async () => {
    await expect(
      build(null, { exists: false, mine: false, fileName: null }, false).read(
        "SO-20260101-9999",
        viewer,
        caller,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
