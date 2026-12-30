import { describe, expect, it, vi } from "vitest";
import type { Database } from "../../database/database.js";
import type { DocumentFilingRepository } from "./document-filing.repository.js";
import { DocumentFilingService } from "./document-filing.service.js";
import type { DocumentPayeeRepository } from "./document-payee.repository.js";
import type { DocumentRecord } from "./document-types.js";
import type { DocumentRepository } from "./document.repository.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const ME = "0198a3c2-4b1e-7c4a-9f10-000000000001";

function documentOf(over: Partial<DocumentRecord> = {}): DocumentRecord {
  return {
    id: ID,
    fileName: "Synthetic PO.pdf",
    status: "NEEDS_REVIEW",
    uploadedById: ME,
    dedupeScope: `user:${ME}`,
    orderNo: null,
    classification: null,
    ...over,
  } as unknown as DocumentRecord;
}

function setup(document: DocumentRecord | null) {
  const calls: string[] = [];
  const documents = {
    lock: vi.fn(() => {
      calls.push("lock");
      return Promise.resolve(document);
    }),
    findById: vi.fn(() => {
      calls.push("find");
      return Promise.resolve(document);
    }),
    extractionOf: vi.fn(() => {
      calls.push("extraction");
      return Promise.resolve(null);
    }),
  };
  const filings = {
    save: vi.fn(() => {
      calls.push("save");
      return Promise.resolve(true);
    }),
    remove: vi.fn(() => {
      calls.push("remove");
      return Promise.resolve(true);
    }),
    attachedOrderOf: vi.fn(() => Promise.resolve("SO-A")),
    liveIdsAfter: vi.fn((after: string | null, size: number) =>
      Promise.resolve(["a", "b", "c"].slice(0, size)),
    ),
  };
  const payees = {
    vendorOf: vi.fn((): Promise<{ vendorName: string } | null> =>
      Promise.resolve(null),
    ),
  };
  // A service that opened its own transaction would call this: it must not.
  const transaction = vi.fn(<T>(work: () => Promise<T>) => work());
  const service = new DocumentFilingService(
    { transaction } as unknown as Database,
    documents as unknown as DocumentRepository,
    filings as unknown as DocumentFilingRepository,
    payees as unknown as DocumentPayeeRepository,
  );
  return { service, documents, filings, payees, calls, transaction };
}

describe("DocumentFilingService", () => {
  it("refresh takes the lock before it reads and then writes the record", async () => {
    const t = setup(documentOf());
    await t.service.refresh(ID);
    expect(t.calls).toEqual(["lock", "extraction", "save"]);
    expect(t.filings.save).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: ID,
        storedById: ME,
        orderNo: "SO-A",
        orderLinkKind: "ATTACHED",
        searchText: "synthetic po.pdf so-a",
      }),
    );
  });

  it("files a vendor's paper under the vendor a person picked", async () => {
    const t = setup(documentOf());
    t.payees.vendorOf.mockResolvedValue({ vendorName: "Demo Vendor Pte Ltd" });
    await t.service.refresh(ID);
    expect(t.filings.save).toHaveBeenCalledWith(
      expect.objectContaining({ companyName: "Demo Vendor Pte Ltd" }),
    );
  });

  it("refresh does not open a transaction of its own", async () => {
    const t = setup(documentOf());
    await t.service.refresh(ID);
    await t.service.refreshWithoutLock(ID);
    await t.service.remove(ID);
    expect(t.transaction).not.toHaveBeenCalled();
  });

  it("refresh of a deleted document removes the filing", async () => {
    const t = setup(documentOf({ status: "DELETED" }));
    await t.service.refresh(ID);
    expect(t.filings.remove).toHaveBeenCalledWith(ID);
    expect(t.filings.save).not.toHaveBeenCalled();
  });

  it("refresh of an unknown document removes the filing", async () => {
    const t = setup(null);
    await t.service.refresh(ID);
    expect(t.filings.remove).toHaveBeenCalledWith(ID);
    expect(t.filings.save).not.toHaveBeenCalled();
  });

  it("refreshWithoutLock reads the document and never locks it", async () => {
    const t = setup(documentOf());
    await t.service.refreshWithoutLock(ID);
    expect(t.documents.lock).not.toHaveBeenCalled();
    expect(t.calls).toEqual(["find", "extraction", "save"]);
  });

  it("remove deletes the filing", async () => {
    const t = setup(documentOf());
    await t.service.remove(ID);
    expect(t.filings.remove).toHaveBeenCalledWith(ID);
  });

  it("rebuildPage gives the last id as the cursor of a full page, and none at the end", async () => {
    const t = setup(documentOf());
    const full = await t.service.rebuildPage(null, 3);
    expect(full).toEqual({ scanned: 3, written: 3, next: "c" });
    expect(t.transaction).toHaveBeenCalledTimes(3);
    const last = await t.service.rebuildPage("c", 5);
    expect(last.next).toBeNull();
    expect(t.filings.liveIdsAfter).toHaveBeenLastCalledWith("c", 5);
  });
});
