import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

// P-55: the four source columns of an order are one fact, a file makes one
// live order, a document makes one live order, and a void frees both. Run
// against the migrated test database, as the partial indexes cannot be
// declared in the Prisma schema.
const USER = "00000000-0000-4000-8000-0000000000b1";
const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

describe("the source of an order in the database (P-55)", () => {
  let client: pg.Client;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
    await resetTestData();
  });

  let sequence = 0;
  async function insertOrder(
    source: {
      documentId: string | null;
      sha: string | null;
      confirmedById: string | null;
      confirmedAt: Date | null;
    },
    captureState = "DRAFT",
  ): Promise<void> {
    sequence += 1;
    await client.query(
      `INSERT INTO "SalesOrder"
         ("id","orderNo","captureState","customerNo","externalDocumentNo","orderDate","createdBy","updatedAt",
          "sourceDocumentId","sourceFileSha256","sourceConfirmedById","sourceConfirmedAt")
       VALUES ($1, $2, $3::"OrderCaptureState", 'C-0036', $4, '2026-12-01', $5, now(), $6, $7, $8, $9)`,
      [
        randomUUID(),
        `SO-TEST-${String(sequence)}`,
        captureState,
        `PO-${String(sequence)}`,
        USER,
        source.documentId,
        source.sha,
        source.confirmedById,
        source.confirmedAt,
      ],
    );
  }

  const full = (documentId: string, sha: string) => ({
    documentId,
    sha,
    confirmedById: USER,
    confirmedAt: new Date("2026-12-24T01:00:00.000Z"),
  });
  const none = {
    documentId: null,
    sha: null,
    confirmedById: null,
    confirmedAt: null,
  };

  it("takes an order with all four columns, or with none", async () => {
    await insertOrder(none);
    await insertOrder(full(randomUUID(), SHA_A));
  });

  it("refuses an order with only some of the four", async () => {
    await expect(
      insertOrder({ ...none, documentId: randomUUID() }),
    ).rejects.toThrow(/SalesOrder_source_all_or_none_check/);
    await expect(
      insertOrder({ ...full(randomUUID(), SHA_B), confirmedAt: null }),
    ).rejects.toThrow(/SalesOrder_source_all_or_none_check/);
  });

  it("refuses a file hash that is not 64 lower-case hex characters", async () => {
    await expect(
      insertOrder(full(randomUUID(), "A".repeat(64))),
    ).rejects.toThrow(/SalesOrder_sourceFileSha256_check/);
    await expect(insertOrder(full(randomUUID(), "abc"))).rejects.toThrow(
      /SalesOrder_sourceFileSha256_check/,
    );
  });

  it("holds one live order per source document and one per source file, and a void frees both", async () => {
    const doc = randomUUID();
    const sha = "c".repeat(64);
    await insertOrder(full(doc, sha));
    await expect(insertOrder(full(doc, "d".repeat(64)))).rejects.toThrow(
      /SalesOrder_live_source_document_key/,
    );
    await expect(insertOrder(full(randomUUID(), sha))).rejects.toThrow(
      /SalesOrder_live_source_file_key/,
    );
    // A submitted order still holds them.
    await expect(
      insertOrder(full(randomUUID(), sha), "SUBMITTED"),
    ).rejects.toThrow(/SalesOrder_live_source_file_key/);

    await client.query(
      `UPDATE "SalesOrder" SET "captureState" = 'VOID' WHERE "sourceDocumentId" = $1`,
      [doc],
    );
    // A void keeps its columns as history, and a new order may use the same document and file.
    await insertOrder(full(doc, sha));
    // The voided one and the live one now both name the document.
    const { rows } = await client.query<{ count: string }>(
      `SELECT count(*) FROM "SalesOrder" WHERE "sourceDocumentId" = $1`,
      [doc],
    );
    expect(rows[0]?.count).toBe("2");
  });
});
