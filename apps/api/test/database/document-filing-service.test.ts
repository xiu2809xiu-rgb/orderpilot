import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { PrismaService } from "../../src/database/prisma.service.js";
import { DocumentFilingRepository } from "../../src/modules/documents/document-filing.repository.js";
import { DocumentFilingService } from "../../src/modules/documents/document-filing.service.js";
import {
  makeDocument,
  makeExtraction,
} from "../support/document-filing-fixtures.js";
import { resetTestData } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

describe("DocumentFilingService", () => {
  let t: TestContext;
  let db: Database;
  let plain: PrismaService;
  let service: DocumentFilingService;
  let filings: DocumentFilingRepository;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
    db = t.app.get(Database);
    plain = t.app.get(PrismaService);
    service = t.app.get(DocumentFilingService);
    filings = t.app.get(DocumentFilingRepository);
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  const poFields = (po: string) => [
    { key: "poNumber", value: po },
    { key: "lines.partNumber", value: "KX-4410-BLK", lineIndex: 0 },
  ];

  it("refresh joins the caller's transaction", async () => {
    const id = await makeDocument(db.client, "joins");
    await makeExtraction(db.client, id, "CUSTOMER_PO", poFields("PO-JOIN-1"));
    let seenInside: string | null | undefined;
    let seenOutside: string | null | undefined = "unset";
    await db.transaction(async () => {
      await service.refresh(id);
      seenInside = (
        await db.client.documentFiling.findUnique({ where: { documentId: id } })
      )?.poNo;
      // Another connection cannot see a row the open transaction has not committed.
      seenOutside = (
        await plain.client.documentFiling.findUnique({
          where: { documentId: id },
        })
      )?.poNo;
    });
    expect(seenInside).toBe("PO-JOIN-1");
    expect(seenOutside).toBeUndefined();
    expect((await filings.find(id))?.poNo).toBe("PO-JOIN-1");
  });

  it("refresh in a rolled back transaction leaves the old filing", async () => {
    const id = await makeDocument(db.client, "rollback");
    await makeExtraction(db.client, id, "CUSTOMER_PO", poFields("PO-OLD-1"));
    await service.refresh(id);
    await db.client.documentField.updateMany({
      where: { key: "poNumber", extraction: { documentId: id } },
      data: { value: "PO-NEW-1" },
    });
    await expect(
      db.transaction(async () => {
        await service.refresh(id);
        throw new Error("the business change failed");
      }),
    ).rejects.toThrow("the business change failed");
    expect((await filings.find(id))?.poNo).toBe("PO-OLD-1");
  });

  it("remove deletes the row and its parts", async () => {
    const id = await makeDocument(db.client, "remove");
    await makeExtraction(db.client, id, "CUSTOMER_PO", poFields("PO-RM-1"));
    await service.refresh(id);
    expect((await filings.find(id))?.parts).toHaveLength(1);
    await service.remove(id);
    expect(await filings.find(id)).toBeNull();
    expect(
      await db.client.documentFilingPart.count({ where: { documentId: id } }),
    ).toBe(0);
  });

  it("refresh of a deleted document removes the filing", async () => {
    const id = await makeDocument(db.client, "tombstone");
    await service.refresh(id);
    expect(await filings.find(id)).not.toBeNull();
    await db.client.document.update({
      where: { id },
      data: {
        status: "DELETED",
        deletedAt: new Date(),
        deleteReasonCode: "PERSON",
        deletedById: "00000000-0000-4000-8000-0000000000f1",
      },
    });
    await service.refresh(id);
    expect(await filings.find(id)).toBeNull();
  });

  it("two refreshes in turn leave the newest facts", async () => {
    const id = await makeDocument(db.client, "turns");
    await makeExtraction(db.client, id, "CUSTOMER_PO", poFields("PO-ONE"));
    await service.refresh(id);
    await db.client.documentField.updateMany({
      where: { key: "poNumber", extraction: { documentId: id } },
      data: { value: "PO-TWO" },
    });
    await service.refresh(id);
    expect((await filings.find(id))?.poNo).toBe("PO-TWO");
  });

  it("rebuildPage returns the next cursor and is idempotent", async () => {
    await resetTestData({ seed: false });
    const ids: string[] = [];
    for (const name of ["page-a", "page-b", "page-c", "page-d", "page-e"]) {
      const id = await makeDocument(db.client, name);
      await makeExtraction(
        db.client,
        id,
        "CUSTOMER_PO",
        poFields(`PO-${name}`),
      );
      ids.push(id);
    }
    // One more with no filing and one deleted: the tombstone is never filed.
    await makeDocument(db.client, "page-gone", { status: "DELETED" });
    const sorted = [...ids].sort();

    let cursor: string | null = null;
    let scanned = 0;
    let written = 0;
    let pages = 0;
    do {
      const page = await service.rebuildPage(cursor, 2);
      scanned += page.scanned;
      written += page.written;
      cursor = page.next;
      pages += 1;
    } while (cursor !== null);
    expect({ scanned, written, pages }).toEqual({
      scanned: 5,
      written: 5,
      pages: 3,
    });
    expect(await db.client.documentFiling.count()).toBe(5);

    const first = await db.client.documentFiling.findMany({
      orderBy: { documentId: "asc" },
    });
    expect(first.map((row) => row.documentId)).toEqual(sorted);
    const again = await service.rebuildPage(null, 100);
    expect(again).toEqual({ scanned: 5, written: 0, next: null });
    const second = await db.client.documentFiling.findMany({
      orderBy: { documentId: "asc" },
    });
    expect(second.map((row) => row.updatedAt.toISOString())).toEqual(
      first.map((row) => row.updatedAt.toISOString()),
    );
  });
});
