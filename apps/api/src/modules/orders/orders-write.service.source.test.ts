import { Logger } from "@nestjs/common";
import type { CreateSalesOrderBody } from "@orderpilot/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditInput, AuditService } from "../../audit/audit.service.js";
import type { Database } from "../../database/database.js";
import type { UserRepository } from "../../users/user.repository.js";
import type {
  DocumentOrderSource,
  OrderSourceFacts,
} from "../documents/document-order-source.service.js";
import { ConnectorError } from "../connectors/domain/system-connector.js";
import type { CustomerLookup } from "../master-data/customer-lookup.js";
import type { ItemLookup } from "../master-data/item-lookup.js";
import type { PoMasterLists } from "../master-data/po-master-lists.js";
import { SourceRefusedError } from "./domain/order-source-refusal.js";
import {
  DuplicateOrderError,
  OrderConflictError,
} from "./domain/order-errors.js";
import type { OrderHandoff } from "./domain/order-handoff.js";
import { OrderMasking } from "./domain/order-masking.js";
import { SalesOrder } from "./domain/sales-order.js";
import type { OrderAttachmentService } from "./order-attachment.service.js";
import { OrderSourceGate } from "./order-source.gate.js";
import type { OrderNumberAllocator } from "./order-number.allocator.js";
import type { OrdersService } from "./orders.service.js";
import { OrdersWriteService } from "./orders-write.service.js";
import type { SalesOrderRepository } from "./sales-order.repository.js";

const actor = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "support@example.test",
  displayName: "Synthetic Support",
  role: "SUPPORT",
} as const;
const info = { ip: null, traceId: "t-1", demo: false, sessionId: "s-1" };
const DOC = "00000000-0000-4000-8000-0000000000d1";
const body: CreateSalesOrderBody = {
  customerNo: "C-0001",
  externalDocumentNo: "PO-77",
  orderDate: "2026-12-01",
  shipmentDate: null,
  prepaymentPercent: "0",
  lines: [{ itemNo: "I-0001", quantity: "1", unitPrice: "2.00" }],
  sourceDocument: { id: DOC, version: 3, warningsChecked: [] },
};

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
      customerNumber: "C-0001",
      poNumber: "po-77",
      poDate: "2026-12-01",
      requiredDate: null,
      currency: "USD",
      paymentTerms: null,
      incoterms: null,
    },
    lines: [
      {
        lineIndex: 0,
        partNumber: "PN-1",
        description: "Item",
        quantity: "1",
        unitPrice: "2.00",
        amount: "2.00",
      },
    ],
    ...patch,
  };
}

interface Options {
  facts?: OrderSourceFacts;
  claim?: { version: number; orderNo: string | null; status?: string } | null;
  insertFails?: boolean;
  byDocument?: string | null;
  byFile?: string | null;
  fileOrdered?: string | null;
  /** A live order that holds the document before this save: a race lost to another save. */
  documentOrdered?: string | null;
  byPo?: string | null;
  markWrites?: boolean;
  /** Makes the master lists fail, as a connector that cannot answer. */
  listsFail?: Error;
  /** Makes the read of the document fail, before any rule is judged. */
  readFails?: Error;
}

function build(options: Options = {}) {
  const steps: string[] = [];
  const audits: AuditInput[] = [];
  let open = false;
  let failed = false;
  const database = {
    transaction: async <T>(work: () => Promise<T>): Promise<T> => {
      open = true;
      try {
        return await work();
      } finally {
        open = false;
      }
    },
  };
  const repository = {
    findLiveByPo: () => Promise.resolve(failed ? (options.byPo ?? null) : null),
    findLiveBySourceFile: () =>
      Promise.resolve(
        failed ? (options.byFile ?? null) : (options.fileOrdered ?? null),
      ),
    findLiveBySourceDocument: () =>
      Promise.resolve(
        failed
          ? (options.byDocument ?? null)
          : (options.documentOrdered ?? null),
      ),
    insert: (order: SalesOrder) => {
      steps.push(`insert:${order.source?.documentId ?? "none"}`);
      if (options.insertFails) {
        failed = true;
        return Promise.reject(new OrderConflictError("clash"));
      }
      return Promise.resolve(order);
    },
  };
  const documents = {
    forOrder: () => {
      steps.push("forOrder");
      if (options.readFails !== undefined)
        return Promise.reject(options.readFails);
      return Promise.resolve(options.facts ?? facts());
    },
    claimForOrder: () => {
      steps.push(open ? "claim-inside" : "claim-outside");
      const claim =
        options.claim === undefined
          ? { version: 3, orderNo: null }
          : options.claim;
      return Promise.resolve(
        claim === null
          ? null
          : {
              status: "CONFIRMED",
              documentType: "CUSTOMER_PO",
              readAs: "CUSTOMER_PO",
              ...claim,
            },
      );
    },
    markOrdered: () => {
      steps.push("mark");
      return Promise.resolve(options.markWrites ?? true);
    },
    lockForRelease: () => {
      steps.push("lock-document");
      return Promise.resolve();
    },
    releaseFromOrder: (_d: string, orderNo: string) => {
      steps.push(`release:${orderNo}`);
      return Promise.resolve(true);
    },
  };
  const audit = {
    record: (input: AuditInput) => {
      steps.push(`audit:${input.action}`);
      audits.push(input);
      return Promise.resolve({});
    },
  };
  const reader = {
    customers: () =>
      options.listsFail === undefined
        ? Promise.resolve([{ no: "C-0001", name: "Synthetic Co" }])
        : Promise.reject(options.listsFail),
    items: () =>
      options.listsFail === undefined
        ? Promise.resolve([
            {
              no: "I-0001",
              description: "Item",
              partNumber: "PN-1",
              vendorItemNo: "V-1",
            },
          ])
        : Promise.reject(options.listsFail),
  };
  const gate = new OrderSourceGate(
    documents as unknown as DocumentOrderSource,
    repository as unknown as SalesOrderRepository,
    reader as unknown as PoMasterLists,
    {
      namesByIds: () => Promise.resolve(new Map()),
    } as unknown as UserRepository,
    audit as unknown as AuditService,
  );
  const service = new OrdersWriteService(
    database as unknown as Database,
    repository as unknown as SalesOrderRepository,
    {
      next: () => {
        steps.push(open ? "number-inside" : "number-outside");
        return Promise.resolve("SO-20261201-0001");
      },
    } as unknown as OrderNumberAllocator,
    audit as unknown as AuditService,
    {
      namesOf: () => Promise.resolve(new Map([["C-0001", "Synthetic Co"]])),
    } as unknown as CustomerLookup,
    {
      detailsOf: () =>
        Promise.resolve(
          new Map([["I-0001", { description: "Item", unitPrice: "2.00" }]]),
        ),
    } as unknown as ItemLookup,
    new OrderMasking(),
    {
      one: () => Promise.resolve({ orderNo: "SO-20261201-0001" }),
    } as unknown as OrdersService,
    {} as unknown as OrderHandoff,
    gate,
    {
      releaseAll: () => Promise.resolve(),
    } as unknown as OrderAttachmentService,
  );
  return { service, steps, audits, repository };
}

async function refusal(
  options: Options,
  patch: Partial<CreateSalesOrderBody> = {},
): Promise<SourceRefusedError> {
  const { service } = build(options);
  const error: unknown = await service
    .create({ ...body, ...patch }, actor, info)
    .catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SourceRefusedError);
  return error as SourceRefusedError;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OrdersWriteService.create from a document", () => {
  it("takes the document lock first, then the number, inserts with the source, marks it, and audits the source facts", async () => {
    const { service, steps, audits } = build();
    await service.create(body, actor, info);
    const inside = steps.slice(steps.indexOf("claim-inside"));
    expect(inside).toEqual([
      "claim-inside",
      "number-inside",
      `insert:${DOC}`,
      "mark",
      "audit:order.created",
    ]);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.changes).toMatchObject({
      sourceDocumentId: DOC,
      documentVersion: 3,
      confirmedById: "00000000-0000-4000-8000-0000000000a1",
      warningsChecked: "",
      customerMatched: true,
      linesMatched: 1,
    });
    expect(JSON.stringify(audits[0]?.changes)).not.toContain("2.00");
  });

  it("fails closed when the master lists are unavailable: the same error, no refusal row, nothing written", async () => {
    const down = new ConnectorError("network", true);
    const { service, steps, audits } = build({ listsFail: down });
    // The lists are read for the matches before the transaction opens and
    // outside the refusal catch, so no outage warning is logged on this path.
    await expect(service.create(body, actor, info)).rejects.toBe(down);
    expect(audits).toEqual([]);
    expect(steps.some((s) => s.startsWith("insert"))).toBe(false);
  });

  it("answers a connector outage met in the create route's checks with the same error, no refusal row, and one warning", async () => {
    const warned = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const down = new ConnectorError("network", true);
    const { service, audits } = build({ readFails: down });
    await expect(service.create(body, actor, info)).rejects.toBe(down);
    expect(audits).toEqual([]);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(String(warned.mock.calls[0]?.[0])).toBe(
      "Master data was unavailable for an order from a document (network).",
    );
  });

  it("counts matches from the server's own seed: another customer is not a match", async () => {
    const { service, audits } = build({
      facts: facts({
        header: { ...facts().header, customerNumber: "C-0009" },
      }),
    });
    await service.create(body, actor, info);
    expect(audits[0]?.changes).toMatchObject({ customerMatched: false });
  });

  it.each<[string, Options, Partial<CreateSalesOrderBody>]>([
    ["not_confirmed", { facts: facts({ status: "NEEDS_REVIEW" }) }, {}],
    [
      "not_a_customer_po",
      { facts: facts({ documentType: "SALES_INVOICE" }) },
      {},
    ],
    ["order_made", { facts: facts({ orderNo: "SO-20261130-0009" }) }, {}],
    [
      "stale",
      {},
      { sourceDocument: { id: DOC, version: 2, warningsChecked: [] } },
    ],
    ["po_number_differs", {}, { externalDocumentNo: "PO-78" }],
    [
      "currency_not_usd",
      {
        facts: facts({
          header: { ...facts().header, currency: "SGD" },
        }),
      },
      {},
    ],
    [
      "warnings_not_checked",
      { facts: facts({ warnings: ["lines_do_not_add_up"] }) },
      {},
    ],
    ["file_ordered", { fileOrdered: "SO-20261130-0004" }, {}],
  ])(
    "refuses %s before anything is written and audits it once",
    async (reason, options: Options, patch: Partial<CreateSalesOrderBody>) => {
      const { service, steps, audits } = build(options);
      const error: unknown = await service
        .create({ ...body, ...patch }, actor, info)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SourceRefusedError);
      expect((error as SourceRefusedError).reason).toBe(reason);
      expect(steps.some((s) => s.startsWith("insert"))).toBe(false);
      expect(steps).not.toContain("claim-inside");
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "order.create.refused",
        entityId: DOC,
        changes: { reasonCode: reason, route: "create", sourceDocumentId: DOC },
      });
    },
  );

  it("answers order_made, not file_ordered, when a live order made from this document is found by both", async () => {
    // The read of the document came before the other save committed, so only
    // the live order found after it tells this save that it lost (#659).
    const { service, steps, audits } = build({
      documentOrdered: "SO-20261130-0007",
      fileOrdered: "SO-20261130-0007",
    });
    const error: unknown = await service
      .create(body, actor, info)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SourceRefusedError);
    expect((error as SourceRefusedError).reason).toBe("order_made");
    expect((error as SourceRefusedError).details).toContainEqual({
      path: "existingOrderNo",
      message: "SO-20261130-0007",
    });
    expect(steps.some((s) => s.startsWith("insert"))).toBe(false);
    expect(audits).toHaveLength(1);
  });

  it("names the existing order for order_made and file_ordered", async () => {
    const made = await refusal({
      facts: facts({ orderNo: "SO-20261130-0009" }),
    });
    expect(made.details).toContainEqual({
      path: "existingOrderNo",
      message: "SO-20261130-0009",
    });
    const file = await refusal({ fileOrdered: "SO-20261130-0004" });
    expect(file.details).toContainEqual({
      path: "existingOrderNo",
      message: "SO-20261130-0004",
    });
  });

  it("answers the PO number mismatch on externalDocumentNo with a 400, and no sentence carries the PO number", async () => {
    const error = await refusal({}, { externalDocumentNo: "PO-78" });
    expect(error.httpStatus).toBe(400);
    expect(error.details?.[0]?.path).toBe("externalDocumentNo");
    for (const reason of [
      await refusal({}, { externalDocumentNo: "PO-78" }),
      await refusal({ facts: facts({ orderNo: "SO-1" }) }),
      await refusal({ fileOrdered: "SO-2" }),
    ]) {
      expect(JSON.stringify([reason.message, reason.details])).not.toMatch(
        /PO-7/,
      );
    }
  });

  it("compares the PO number ignoring case and spacing", async () => {
    const { service } = build();
    await expect(
      service.create({ ...body, externalDocumentNo: "  PO-77 " }, actor, info),
    ).resolves.toBeDefined();
  });

  it("refuses inside the transaction when a faster save holds the document, and audits once after", async () => {
    const { service, steps, audits } = build({
      claim: { version: 4, orderNo: "SO-20261201-0002" },
    });
    const error: unknown = await service
      .create(body, actor, info)
      .catch((e: unknown) => e);
    expect((error as SourceRefusedError).reason).toBe("order_made");
    expect(steps).not.toContain("number-inside");
    expect(audits.map((a) => a.action)).toEqual(["order.create.refused"]);
  });

  it("reports stale when the locked version moved, and a vanished document as not found", async () => {
    const stale = await build({ claim: { version: 4, orderNo: null } })
      .service.create(body, actor, info)
      .catch((e: unknown) => e);
    expect((stale as SourceRefusedError).reason).toBe("stale");
    const gone = await build({ claim: null })
      .service.create(body, actor, info)
      .catch((e: unknown) => e);
    expect((gone as { code: string }).code).toBe("NOT_FOUND");
  });

  // The Database mock only runs the callback and rolls nothing back: the
  // rollback itself is the real transaction's (the integration tests see it),
  // and the claim under the lock makes this mark failure unreachable in
  // practice. This proves the refusal's reason and its one audit row only.
  it("answers order_made and writes one refusal row when the document refuses the mark", async () => {
    const { service, audits } = build({ markWrites: false });
    const error: unknown = await service
      .create(body, actor, info)
      .catch((e: unknown) => e);
    expect((error as SourceRefusedError).reason).toBe("order_made");
    expect(audits.map((a) => a.action)).toEqual(["order.create.refused"]);
  });

  it("maps a unique violation to the winner by document, then by file, after the rollback", async () => {
    const byDoc = await build({
      insertFails: true,
      byDocument: "SO-20261201-0005",
      byFile: "SO-20261201-0006",
    })
      .service.create(body, actor, info)
      .catch((e: unknown) => e);
    expect((byDoc as SourceRefusedError).reason).toBe("order_made");
    expect((byDoc as SourceRefusedError).details).toContainEqual({
      path: "existingOrderNo",
      message: "SO-20261201-0005",
    });
    const byFile = await build({
      insertFails: true,
      byFile: "SO-20261201-0006",
    })
      .service.create(body, actor, info)
      .catch((e: unknown) => e);
    expect((byFile as SourceRefusedError).reason).toBe("file_ordered");
  });

  it("maps a unique violation held only by the customer and PO number to the duplicate order", async () => {
    const error: unknown = await build({
      insertFails: true,
      byPo: "SO-20261201-0007",
    })
      .service.create(body, actor, info)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DuplicateOrderError);
    expect((error as DuplicateOrderError).details).toContainEqual({
      path: "existingOrderNo",
      message: "SO-20261201-0007",
    });
  });

  it("writes no source and no document call for an order typed in", async () => {
    const { service, steps, audits } = build();
    const typed: CreateSalesOrderBody = { ...body };
    delete typed.sourceDocument;
    await service.create(typed, actor, info);
    expect(
      steps.some(
        (s) => s.startsWith("claim") || s === "forOrder" || s === "mark",
      ),
    ).toBe(false);
    expect(audits[0]?.changes).not.toHaveProperty("sourceDocumentId");
  });
});

describe("a draft made from a document", () => {
  const source = {
    documentId: DOC,
    fileSha256: "a".repeat(64),
    confirmedById: "00000000-0000-4000-8000-0000000000a1",
    confirmedAt: new Date("2026-12-01T03:00:00.000Z"),
  };
  const draft = new SalesOrder({
    orderNo: "SO-20261201-0001",
    navisionNo: null,
    captureState: "draft",
    customerNo: "C-0001",
    externalDocumentNo: "PO-77",
    orderDate: "2026-12-01",
    shipmentDate: null,
    currencyCode: "USD",
    prepaymentPercent: "0.00",
    createdBy: actor.id,
    version: 1,
    source,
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

  function serviceFor(stored: SalesOrder, markVoid = true) {
    const { service, steps, repository } = build();
    Object.assign(repository, {
      findByNo: () => Promise.resolve(stored),
      markVoid: () => {
        steps.push("markVoid");
        return Promise.resolve(markVoid);
      },
      update: () => Promise.resolve(true),
    });
    return { service, steps };
  }

  it("keeps its PO number: a PATCH that changes it is a 400 on externalDocumentNo", async () => {
    const { service } = serviceFor(draft);
    const error: unknown = await service
      .update(
        "SO-20261201-0001",
        { version: 1, externalDocumentNo: "PO-99" },
        actor,
        info,
      )
      .catch((e: unknown) => e);
    expect((error as { details: { path: string }[] }).details[0]?.path).toBe(
      "externalDocumentNo",
    );
    await expect(
      service.update(
        "SO-20261201-0001",
        { version: 1, externalDocumentNo: "po-77" },
        actor,
        info,
      ),
    ).resolves.toBeDefined();
  });

  it("locks the document, then the order, then writes the release row, then the void row", async () => {
    const { service, steps } = serviceFor(draft);
    await service.voidDraft(
      "SO-20261201-0001",
      { version: 1, reason: "Wrong PO" },
      actor,
      info,
    );
    const at = (step: string) => steps.indexOf(step);
    expect(at("lock-document")).toBeGreaterThanOrEqual(0);
    expect(at("lock-document")).toBeLessThan(at("markVoid"));
    expect(at("markVoid")).toBeLessThan(at("release:SO-20261201-0001"));
    expect(at("release:SO-20261201-0001")).toBeLessThan(
      at("audit:order.voided"),
    );
  });

  it("answers conflict, and writes no void row, when the guarded void misses", async () => {
    const { service, steps } = serviceFor(draft, false);
    const error: unknown = await service
      .voidDraft(
        "SO-20261201-0001",
        { version: 1, reason: "Wrong PO" },
        actor,
        info,
      )
      .catch((e: unknown) => e);
    expect((error as { code: string }).code).toBe("CONFLICT");
    expect(steps).not.toContain("audit:order.voided");
    expect(steps.some((s) => s.startsWith("release"))).toBe(false);
  });

  it("does not touch a document when an order typed in is voided", async () => {
    const typed = new SalesOrder({
      orderNo: "SO-20261201-0002",
      navisionNo: null,
      captureState: "draft",
      customerNo: "C-0001",
      externalDocumentNo: "PO-1",
      orderDate: "2026-12-01",
      shipmentDate: null,
      currencyCode: "USD",
      prepaymentPercent: "0.00",
      createdBy: actor.id,
      lines: draft.lines.map((l) => l.toFacts()),
    });
    const { service, steps } = serviceFor(typed);
    await service.voidDraft(
      "SO-20261201-0002",
      { version: 1, reason: "Wrong PO" },
      actor,
      info,
    );
    expect(steps.some((s) => /^(release|lock-document)/.test(s))).toBe(false);
  });
});
