import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

// S3's database half (A-1, ADR 0095): a type is never certain, and the words
// of the table are held by CHECKs, so a bug in a writer cannot store them.

const USER = "00000000-0000-4000-8000-0000000000a1";

describe("the CHECKs of the document type table", () => {
  let client: pg.Client;
  let documentId = "";

  beforeAll(async () => {
    await resetTestData({ seed: false });
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "Document"
         ("id","fileName","byteSize","sha256","objectKey","status","attested","uploadedById","dedupeScope","updatedAt")
       VALUES (gen_random_uuid(), 'a.pdf', 1000, $1, 'documents/2026/12/check.pdf', 'NEEDS_REVIEW', false, $2, $3, now())
       RETURNING "id"`,
      ["c".repeat(64), USER, `user:${USER}`],
    );
    documentId = rows[0]?.id ?? "";
  });
  afterAll(async () => {
    await client.end();
    await resetTestData();
  });

  /** A type row, with one column changed. Rolled back whatever happens, so every case starts clean. */
  async function insert(over: Record<string, unknown>): Promise<void> {
    const row: Record<string, unknown> = {
      // Prisma makes the id, so the table has no default for it.
      id: randomUUID(),
      documentId,
      runNo: 1,
      mock: true,
      model: "mock",
      promptVersion: "classify-document/1",
      type: "PACKING_LIST",
      certainty: "clear",
      confidence: 0.95,
      evidence: "exact",
      ...over,
    };
    const columns = Object.keys(row);
    await client.query("BEGIN");
    try {
      await client.query(
        `INSERT INTO "DocumentClassification" (${columns.map((c) => `"${c}"`).join(",")})
         VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(",")})`,
        columns.map((c) => row[c]),
      );
    } finally {
      await client.query("ROLLBACK");
    }
  }

  it("accepts a good row", async () => {
    await expect(insert({})).resolves.toBeUndefined();
    await expect(insert({ confidence: 0.98 })).resolves.toBeUndefined();
  });

  it("refuses a confidence of 1.00", async () => {
    await expect(insert({ confidence: 1 })).rejects.toThrow(
      /confidence_below_one/,
    );
  });

  it("refuses an evidence word outside the five, a type outside the seven and a run below 1", async () => {
    await expect(insert({ evidence: "not_printed" })).rejects.toThrow(
      /evidence_is_known/,
    );
    await expect(insert({ type: "SPR_FORM" })).rejects.toThrow(/type_is_known/);
    await expect(insert({ runNo: 0 })).rejects.toThrow(/run_from_one/);
  });

  it("refuses half a decision", async () => {
    await expect(insert({ decidedType: "OTHER" })).rejects.toThrow(
      /decision_is_whole/,
    );
  });
});
