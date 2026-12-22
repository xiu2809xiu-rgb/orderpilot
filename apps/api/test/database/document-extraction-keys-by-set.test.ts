import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { DocumentRepository } from "../../src/modules/documents/document.repository.js";
import { resetTestData } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

// A stored key is read by the set of the type the fields were read as (A-2,
// ADR 0096, 6.2): one outside its set throws, as a PO key outside the PO's list
// always did, and no CHECK could say it because a CHECK sees one row.

const USER = "00000000-0000-4000-8000-0000000000a1";

describe("the keys of a stored extraction are read by its own set", () => {
  let t: TestContext;
  let db: Database;
  let documents: DocumentRepository;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
    db = t.app.get(Database);
    documents = t.app.get(DocumentRepository);
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  async function store(readAs: string, key: string): Promise<string> {
    const document = await db.client.document.create({
      data: {
        fileName: "a.pdf",
        byteSize: 1000,
        sha256: createHash("sha256").update(`${readAs}${key}`).digest("hex"),
        objectKey: `documents/2026/12/${readAs}-${key}.pdf`,
        status: "NEEDS_REVIEW",
        attested: false,
        uploadedById: USER,
        dedupeScope: `user:${USER}`,
      },
    });
    await db.client.documentExtraction.create({
      data: {
        documentId: document.id,
        readAs,
        runNo: 1,
        mock: true,
        model: "mock",
        promptVersion: "x/1",
        lineCount: 0,
        warnings: [],
        fields: {
          create: [
            {
              fieldId: key,
              key,
              position: 0,
              required: false,
              evidence: "exact",
              confidence: 0.95,
              reasons: [],
              segmentIds: ["s1"],
              page: 1,
            },
          ],
        },
      },
    });
    return document.id;
  }

  it("reads a key of the set it was read as, with its group, and says what it was read as", async () => {
    const id = await store("PROFORMA_INVOICE", "amountDue");
    const read = await documents.extractionOf(id);
    expect(read?.readAs).toBe("PROFORMA_INVOICE");
    expect(read?.fields.map((f) => [f.key, f.group])).toEqual([
      ["amountDue", "totals"],
    ]);
  });

  it("throws for a key outside the set, even one of another set", async () => {
    const id = await store("CUSTOMER_PO", "piNumber");
    await expect(documents.extractionOf(id)).rejects.toThrow(RangeError);
    const other = await store("PACKING_LIST", "lines.unitPrice");
    await expect(documents.extractionOf(other)).rejects.toThrow(RangeError);
  });
});
