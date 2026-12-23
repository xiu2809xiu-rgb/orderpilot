import { describe, expect, it, vi } from "vitest";
import { NotFoundError } from "../../common/domain-error.js";
import { DocumentOrderSource } from "./document-order-source.service.js";
import type { DocumentFieldsReadService } from "./document-fields-read.service.js";
import type { DocumentReviewAuditor } from "./document-review-auditor.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import type {
  DocumentRepository,
  StoredExtraction,
} from "./document.repository.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const ME = "0198a3c2-4b1e-7c4a-9f10-000000000001";
const NOW = new Date("2026-12-24T08:00:00.000Z");
const REQUEST: DocumentRequest = { ip: "10.0.0.1", traceId: "trace-o" };
const ORDER = "SO-20261224-0001";

const actor = (over: Partial<DocumentActor> = {}): DocumentActor => ({
  userId: ME,
  role: "SUPPORT",
  displayName: "Sam Support",
  demo: false,
  sessionId: "s1",
  ...over,
});

const field = (
  key: string,
  finalValue: string | null,
  lineIndex: number | null = null,
) =>
  ({
    id: lineIndex === null ? key : `${key}[${String(lineIndex)}]`,
    key,
    lineIndex,
    value: "READ-VALUE-NOT-FINAL",
    finalValue,
  }) as unknown as StoredExtraction["fields"][number];

function extractionOf(over: Partial<StoredExtraction> = {}): StoredExtraction {
  return {
    readAs: "CUSTOMER_PO",
    runNo: 1,
    mock: true,
    model: "mock",
    promptVersion: "p",
    lineCount: 3,
    warnings: ["lines_do_not_add_up", "not_a_po"],
    createdAt: NOW,
    droppedLines: [1],
    fields: [
      field("customerName", "Vellamar Network Stores"),
      field("poNumber", "PO-IN-4807"),
      field("poDate", "2026-12-01"),
      field("requiredDate", null),
      field("currency", "USD"),
      field("lines.partNumber", "AB-1", 0),
      field("lines.quantity", "5", 0),
      field("lines.unitPrice", "46.1700", 0),
      field("lines.partNumber", "DROPPED-1", 1),
      field("lines.partNumber", "CD-2", 2),
      field("lines.quantity", "2", 2),
    ],
    ...over,
  };
}

function setup(
  options: {
    document?: Partial<DocumentRecord> | null;
    extraction?: StoredExtraction | null;
    markedVersion?: number | null;
    clearedVersion?: number | null;
  } = {},
) {
  const calls: string[] = [];
  const document =
    options.document === null
      ? null
      : ({
          id: ID,
          dedupeScope: `user:${ME}`,
          status: "CONFIRMED",
          version: 5,
          sha256: "a".repeat(64),
          fileName: "po.pdf",
          confirmedAt: NOW,
          confirmedById: ME,
          orderNo: null,
          deletedAt: null,
          classification: null,
          readAs: "CUSTOMER_PO",
          ...options.document,
        } as DocumentRecord);
  const documents = {
    lock: vi.fn(() => {
      calls.push("lock");
      return Promise.resolve(document);
    }),
    findById: vi.fn(() => Promise.resolve(document)),
    extractionOf: vi.fn(() =>
      Promise.resolve(
        options.extraction === undefined ? extractionOf() : options.extraction,
      ),
    ),
    markOrdered: vi.fn(() => {
      calls.push("mark");
      return Promise.resolve(
        options.markedVersion === undefined ? 6 : options.markedVersion,
      );
    }),
    clearOrder: vi.fn(() => {
      calls.push("clear");
      return Promise.resolve(
        options.clearedVersion === undefined ? 6 : options.clearedVersion,
      );
    }),
  };
  const gate = {
    open: vi.fn(() => {
      calls.push("gate");
      return document === null
        ? Promise.reject(new NotFoundError("Document"))
        : Promise.resolve(document);
    }),
  };
  const auditor = {
    documentOrdered: vi.fn(() => {
      calls.push("audit-ordered");
      return Promise.resolve();
    }),
    documentOrderReleased: vi.fn(() => {
      calls.push("audit-released");
      return Promise.resolve();
    }),
  };
  const service = new DocumentOrderSource(
    documents as unknown as DocumentRepository,
    gate as unknown as DocumentFieldsReadService,
    auditor as unknown as DocumentReviewAuditor,
  );
  return { service, documents, gate, auditor, calls };
}

describe("DocumentOrderSource.forOrder", () => {
  it("runs the documents gate first, on its own route, and answers the facts", async () => {
    const t = setup();
    const facts = await t.service.forOrder(actor(), ID, REQUEST);
    expect(t.gate.open).toHaveBeenCalledWith(
      actor(),
      ID,
      REQUEST,
      "order.source",
    );
    expect(facts).toMatchObject({
      documentId: ID,
      version: 5,
      status: "CONFIRMED",
      documentType: "CUSTOMER_PO",
      readAs: "CUSTOMER_PO",
      sha256: "a".repeat(64),
      fileName: "po.pdf",
      confirmedAt: NOW,
      confirmedById: ME,
      orderNo: null,
    });
  });

  it("gives final values only, null when absent, and leaves a dropped line out in lineIndex order", async () => {
    const facts = await setup().service.forOrder(actor(), ID, REQUEST);
    expect(facts.header).toEqual({
      customerName: "Vellamar Network Stores",
      customerNumber: null,
      poNumber: "PO-IN-4807",
      poDate: "2026-12-01",
      requiredDate: null,
      currency: "USD",
      paymentTerms: null,
      incoterms: null,
    });
    expect(facts.lines).toEqual([
      {
        lineIndex: 0,
        partNumber: "AB-1",
        description: null,
        quantity: "5",
        unitPrice: "46.1700",
        amount: null,
      },
      {
        lineIndex: 2,
        partNumber: "CD-2",
        description: null,
        quantity: "2",
        unitPrice: null,
        amount: null,
      },
    ]);
    expect(JSON.stringify(facts)).not.toContain("READ-VALUE-NOT-FINAL");
  });

  it("gives the non-blocking warnings only", async () => {
    const facts = await setup().service.forOrder(actor(), ID, REQUEST);
    expect(facts.warnings).toEqual(["lines_do_not_add_up"]);
  });

  it("treats a document with no type row as a customer PO, as the confirm path does", async () => {
    const facts = await setup({
      document: { classification: null },
    }).service.forOrder(actor(), ID, REQUEST);
    expect(facts.documentType).toBe("CUSTOMER_PO");
  });

  it("answers the decided type, and no value, for a document that is not a customer PO", async () => {
    const t = setup({
      document: {
        readAs: "PROFORMA_INVOICE",
        classification: {
          type: "PROFORMA_INVOICE",
          decidedType: "PROFORMA_INVOICE",
        } as DocumentRecord["classification"],
      },
    });
    const facts = await t.service.forOrder(actor(), ID, REQUEST);
    expect(facts.documentType).toBe("PROFORMA_INVOICE");
    expect(facts.readAs).toBe("PROFORMA_INVOICE");
    expect(facts.lines).toEqual([]);
    expect(facts.header.poNumber).toBeNull();
    expect(t.documents.extractionOf).not.toHaveBeenCalled();
  });

  it("answers a PO decided over fields read as another type with no value, and says both types", async () => {
    const facts = await setup({
      document: { readAs: "PACKING_LIST" },
    }).service.forOrder(actor(), ID, REQUEST);
    expect(facts.documentType).toBe("CUSTOMER_PO");
    expect(facts.readAs).toBe("PACKING_LIST");
    expect(facts.lines).toEqual([]);
  });

  it("does not judge: an unconfirmed document with an order is answered as it is", async () => {
    const facts = await setup({
      document: { status: "NEEDS_REVIEW", orderNo: ORDER },
    }).service.forOrder(actor(), ID, REQUEST);
    expect(facts.status).toBe("NEEDS_REVIEW");
    expect(facts.orderNo).toBe(ORDER);
  });

  it("answers empty values when no extraction is stored", async () => {
    const facts = await setup({ extraction: null }).service.forOrder(
      actor(),
      ID,
      REQUEST,
    );
    expect(facts.lines).toEqual([]);
    expect(facts.warnings).toEqual([]);
  });

  it("lets the gate's refusal through and reads nothing", async () => {
    const t = setup({ document: null });
    await expect(
      t.service.forOrder(actor(), ID, REQUEST),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(t.documents.extractionOf).not.toHaveBeenCalled();
  });
});

describe("DocumentOrderSource.claimForOrder", () => {
  it("takes the lock and answers the locked state", async () => {
    const t = setup({ document: { orderNo: ORDER } });
    expect(await t.service.claimForOrder(ID, actor())).toEqual({
      version: 5,
      status: "CONFIRMED",
      documentType: "CUSTOMER_PO",
      readAs: "CUSTOMER_PO",
      orderNo: ORDER,
    });
    expect(t.documents.lock).toHaveBeenCalledWith(ID);
  });

  it("answers null for a document that is gone, deleted or not the actor's", async () => {
    expect(
      await setup({ document: null }).service.claimForOrder(ID, actor()),
    ).toBeNull();
    expect(
      await setup({ document: { status: "DELETED" } }).service.claimForOrder(
        ID,
        actor(),
      ),
    ).toBeNull();
    expect(
      await setup().service.claimForOrder(
        ID,
        actor({ userId: "0198a3c2-4b1e-7c4a-9f10-0000000000ff" }),
      ),
    ).toBeNull();
  });

  it("judges nothing else: a document with an order and another version is answered", async () => {
    const claim = await setup({
      document: { status: "NEEDS_REVIEW", orderNo: ORDER, version: 9 },
    }).service.claimForOrder(ID, actor());
    expect(claim).toMatchObject({ status: "NEEDS_REVIEW", version: 9 });
  });
});

describe("DocumentOrderSource.markOrdered", () => {
  it("writes the order number and audits it with the new version", async () => {
    const t = setup({ markedVersion: 6 });
    expect(await t.service.markOrdered(ID, ORDER, actor(), REQUEST)).toBe(true);
    expect(t.documents.markOrdered).toHaveBeenCalledWith(ID, ORDER);
    expect(t.auditor.documentOrdered).toHaveBeenCalledWith(
      actor(),
      { documentId: ID, orderNo: ORDER, documentVersion: 6 },
      REQUEST,
    );
  });

  it("answers false and audits nothing when the document already has an order", async () => {
    const t = setup({ markedVersion: null });
    expect(await t.service.markOrdered(ID, ORDER, actor(), REQUEST)).toBe(
      false,
    );
    expect(t.auditor.documentOrdered).not.toHaveBeenCalled();
  });
});

describe("DocumentOrderSource.releaseFromOrder", () => {
  it("locks first, clears the order and audits it", async () => {
    const t = setup({ document: { orderNo: ORDER }, clearedVersion: 7 });
    expect(await t.service.releaseFromOrder(ID, ORDER, actor(), REQUEST)).toBe(
      true,
    );
    expect(t.calls).toEqual(["lock", "clear", "audit-released"]);
    expect(t.auditor.documentOrderReleased).toHaveBeenCalledWith(
      actor(),
      { documentId: ID, orderNo: ORDER, documentVersion: 7 },
      REQUEST,
    );
  });

  it("does not release for a person who is not the owner: the void's own right decides", async () => {
    const t = setup({ document: { orderNo: ORDER } });
    const other = actor({ userId: "0198a3c2-4b1e-7c4a-9f10-0000000000ff" });
    expect(await t.service.releaseFromOrder(ID, ORDER, other, REQUEST)).toBe(
      true,
    );
  });

  it("clears nothing when the document names another order, or none", async () => {
    for (const orderNo of ["SO-20261224-0099", null]) {
      const t = setup({ document: { orderNo } });
      expect(
        await t.service.releaseFromOrder(ID, ORDER, actor(), REQUEST),
      ).toBe(false);
      expect(t.documents.clearOrder).not.toHaveBeenCalled();
      expect(t.auditor.documentOrderReleased).not.toHaveBeenCalled();
    }
  });

  it("answers false for a document that is gone", async () => {
    const t = setup({ document: null });
    expect(await t.service.releaseFromOrder(ID, ORDER, actor(), REQUEST)).toBe(
      false,
    );
  });

  it("answers false and audits nothing when the conditional clear wrote nothing", async () => {
    const t = setup({ document: { orderNo: ORDER }, clearedVersion: null });
    expect(await t.service.releaseFromOrder(ID, ORDER, actor(), REQUEST)).toBe(
      false,
    );
    expect(t.auditor.documentOrderReleased).not.toHaveBeenCalled();
  });
});

describe("DocumentOrderSource.describe", () => {
  it("gives the owner the file name", async () => {
    expect(await setup().service.describe(ID, actor())).toEqual({
      exists: true,
      mine: true,
      fileName: "po.pdf",
    });
  });

  it("gives another person only that it exists", async () => {
    const other = actor({ userId: "0198a3c2-4b1e-7c4a-9f10-0000000000ff" });
    expect(await setup().service.describe(ID, other)).toEqual({
      exists: true,
      mine: false,
      fileName: null,
    });
  });

  it("answers not there for an unknown or deleted document", async () => {
    const none = { exists: false, mine: false, fileName: null };
    expect(
      await setup({ document: null }).service.describe(ID, actor()),
    ).toEqual(none);
    expect(
      await setup({ document: { status: "DELETED" } }).service.describe(
        ID,
        actor(),
      ),
    ).toEqual(none);
  });
});
