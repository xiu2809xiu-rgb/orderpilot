import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditInput, AuditService } from "../../audit/audit.service.js";
import { DomainError } from "../../common/domain-error.js";
import { ConnectorError } from "../connectors/domain/system-connector.js";
import type { UserRepository } from "../../users/user.repository.js";
import type {
  DocumentOrderSource,
  OrderSourceFacts,
} from "../documents/document-order-source.service.js";
import type { PoMasterLists } from "../master-data/po-master-lists.js";
import { OrderSeedService } from "./order-seed.service.js";
import { OrderSourceGate } from "./order-source.gate.js";
import type { SalesOrderRepository } from "./sales-order.repository.js";

const actor = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "support@example.test",
  displayName: "Synthetic Support",
  role: "SUPPORT",
} as const;
const caller = { actor, ip: null, traceId: "t-1", demo: false, sessionId: "s" };
const DOC = "00000000-0000-4000-8000-0000000000d1";

function facts(patch: Partial<OrderSourceFacts> = {}): OrderSourceFacts {
  return {
    documentId: DOC,
    version: 3,
    status: "CONFIRMED",
    documentType: "CUSTOMER_PO",
    readAs: "CUSTOMER_PO",
    sha256: "a".repeat(64),
    fileName: "po.pdf",
    confirmedAt: new Date("2026-12-01T03:00:00.000Z"),
    confirmedById: "00000000-0000-4000-8000-0000000000a1",
    orderNo: null,
    warnings: [],
    header: {
      customerName: "Synthetic Co",
      customerNumber: null,
      poNumber: "PO-77",
      poDate: "2026-12-01",
      requiredDate: null,
      currency: "USD",
      paymentTerms: null,
      incoterms: null,
    },
    lines: [],
    ...patch,
  };
}

function build(
  answer: () => Promise<OrderSourceFacts>,
  auditFails = false,
  customers: () => Promise<{ no: string; name: string }[]> = () =>
    Promise.resolve([{ no: "C-0001", name: "Synthetic Co" }]),
) {
  const audits: AuditInput[] = [];
  const gate = new OrderSourceGate(
    { forOrder: answer } as unknown as DocumentOrderSource,
    {} as unknown as SalesOrderRepository,
    {
      customers,
      items: () => Promise.resolve([]),
    } as unknown as PoMasterLists,
    {
      namesByIds: () =>
        Promise.resolve(
          new Map([
            ["00000000-0000-4000-8000-0000000000a1", "Synthetic Confirmer"],
          ]),
        ),
    } as unknown as UserRepository,
    {
      record: (input: AuditInput) => {
        if (auditFails) return Promise.reject(new Error("audit down"));
        audits.push(input);
        return Promise.resolve({});
      },
    } as unknown as AuditService,
  );
  return { service: new OrderSeedService(gate), audits };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OrderSeedService", () => {
  it("answers the seed with the confirmer's name and a possible customer", async () => {
    const { service, audits } = build(() => Promise.resolve(facts()));
    const seed = await service.forDocument(caller, DOC);
    expect(seed.document.confirmedByName).toBe("Synthetic Confirmer");
    expect(seed.customer.matchedNo).toBeNull();
    expect(seed.customer.possibleMatches[0]?.no).toBe("C-0001");
    expect(audits).toEqual([]);
  });

  it.each([
    ["not_confirmed", { status: "NEEDS_REVIEW" as const }],
    ["not_a_customer_po", { readAs: "PROFORMA_INVOICE" as const }],
    ["order_made", { orderNo: "SO-20261201-0001" }],
  ])("refuses %s and audits it once with the route", async (reason, patch) => {
    const { service, audits } = build(() => Promise.resolve(facts(patch)));
    const error: unknown = await service
      .forDocument(caller, DOC)
      .catch((e: unknown) => e);
    expect((error as { reason: string }).reason).toBe(reason);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: "order.create.refused",
      changes: { reasonCode: reason, route: "seed", sourceDocumentId: DOC },
    });
  });

  it("writes no second row for the documents gate's own refusal", async () => {
    const { service, audits } = build(() =>
      Promise.reject(
        new DomainError("FORBIDDEN", "You do not have access to this."),
      ),
    );
    await expect(service.forDocument(caller, DOC)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(audits).toEqual([]);
  });

  it("fails closed when master data is unavailable, and audits no refusal", async () => {
    const warned = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const down = new ConnectorError("network", true);
    const { service, audits } = build(
      () => Promise.resolve(facts()),
      false,
      () => Promise.reject(down),
    );
    await expect(service.forDocument(caller, DOC)).rejects.toBe(down);
    expect(audits).toEqual([]);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(String(warned.mock.calls[0]?.[0])).toBe(
      "Master data was unavailable for an order from a document (network).",
    );
  });

  it("rethrows a plain error from master data, with no audit row and no outage warning", async () => {
    const warned = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const bug = new Error("a plain failure");
    const { service, audits } = build(
      () => Promise.resolve(facts()),
      false,
      () => Promise.reject(bug),
    );
    await expect(service.forDocument(caller, DOC)).rejects.toBe(bug);
    expect(audits).toEqual([]);
    expect(warned).not.toHaveBeenCalled();
  });

  it("keeps the refusal when its audit row cannot be written", async () => {
    const { service } = build(
      () => Promise.resolve(facts({ orderNo: "SO-1" })),
      true,
    );
    await expect(service.forDocument(caller, DOC)).rejects.toMatchObject({
      reason: "order_made",
    });
  });
});
