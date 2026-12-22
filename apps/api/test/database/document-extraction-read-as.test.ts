import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

// S13 (A-2, ADR 0096): the migration's own file, run as the deploy would run
// it, over an extraction stored before it. Reading the SQL, not copying it,
// means this test fails if the file stops doing its job.
const MIGRATION_SQL = readFileSync(
  new URL(
    "../../prisma/migrations/20261222140000_document_extraction_read_as/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

const USER = "00000000-0000-4000-8000-0000000000a1";

describe("the migration that says which type an extraction was read as (A-2, ADR 0096)", () => {
  let client: pg.Client;
  let documentId = "";

  beforeAll(async () => {
    await resetTestData({ seed: false });
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "Document"
         ("id","fileName","byteSize","sha256","objectKey","status","attested","uploadedById","dedupeScope","updatedAt")
       VALUES (gen_random_uuid(), 'a.pdf', 1000, $1, 'documents/2026/12/read-as.pdf', 'NEEDS_REVIEW', false, $2, $3, now())
       RETURNING "id"`,
      ["d".repeat(64), USER, `user:${USER}`],
    );
    documentId = rows[0]?.id ?? "";
  });
  afterAll(async () => {
    await client.end();
    await resetTestData();
  });

  async function insertOld(): Promise<string> {
    const id = randomUUID();
    await client.query(
      `INSERT INTO "DocumentExtraction"
         ("id","documentId","runNo","mock","model","promptVersion","lineCount","warnings")
       VALUES ($1, $2, 1, true, 'mock', 'extract-po/3', 1, '{}')`,
      [id, documentId],
    );
    await client.query(
      `INSERT INTO "DocumentField"
         ("id","extractionId","fieldId","key","position","required","evidence","confidence","reasons","segmentIds")
       VALUES (gen_random_uuid(), $1, 'poNumber', 'poNumber', 0, true, 'exact', 0.95, '{}', '{s1}')`,
      [id],
    );
    return id;
  }

  it("reads every extraction stored before it as a customer PO, keeps no default, and holds the four words", async () => {
    // DDL is transactional: take the column away, put a row of the old shape in, run the file, and undo it all.
    await client.query("BEGIN");
    try {
      await client.query(
        `ALTER TABLE "DocumentExtraction" DROP COLUMN "readAs"`,
      );
      const id = await insertOld();

      await client.query(MIGRATION_SQL);

      const old = await client.query<{ readAs: string }>(
        `SELECT "readAs" FROM "DocumentExtraction" WHERE "id" = $1`,
        [id],
      );
      expect(old.rows).toEqual([{ readAs: "CUSTOMER_PO" }]);
      const fields = await client.query(
        `SELECT 1 FROM "DocumentField" WHERE "extractionId" = $1`,
        [id],
      );
      expect(fields.rowCount).toBe(1);

      const column = await client.query<{
        column_default: string | null;
        is_nullable: string;
      }>(
        `SELECT column_default, is_nullable FROM information_schema.columns
          WHERE table_name = 'DocumentExtraction' AND column_name = 'readAs'`,
      );
      expect(column.rows).toEqual([
        { column_default: null, is_nullable: "NO" },
      ]);

      // A new row must name its type: with no default, leaving it out is refused.
      await client.query("SAVEPOINT attempt");
      await expect(
        client.query(
          `INSERT INTO "DocumentExtraction"
             ("id","documentId","runNo","mock","model","promptVersion","lineCount","warnings")
           VALUES (gen_random_uuid(), $1, 2, true, 'mock', 'extract-po/3', 1, '{}')`,
          [documentId],
        ),
      ).rejects.toThrow(/readAs|not-null|null value/);
      await client.query("ROLLBACK TO SAVEPOINT attempt");

      await client.query("SAVEPOINT attempt");
      await expect(
        client.query(
          `UPDATE "DocumentExtraction" SET "readAs" = 'AWB' WHERE "id" = $1`,
          [id],
        ),
      ).rejects.toThrow(/read_as_is_known/);
      await client.query("ROLLBACK TO SAVEPOINT attempt");
      for (const word of [
        "CUSTOMER_PO",
        "PROFORMA_INVOICE",
        "SALES_INVOICE",
        "PACKING_LIST",
      ]) {
        await client.query(
          `UPDATE "DocumentExtraction" SET "readAs" = $2 WHERE "id" = $1`,
          [id, word],
        );
      }
    } finally {
      await client.query("ROLLBACK");
    }
  });

  it("refuses a type outside the four on a row of the table as it is", async () => {
    await client.query("BEGIN");
    try {
      await expect(
        client.query(
          `INSERT INTO "DocumentExtraction"
             ("id","documentId","runNo","mock","model","promptVersion","lineCount","warnings","readAs")
           VALUES (gen_random_uuid(), $1, 1, true, 'mock', 'extract-po/3', 1, '{}', 'OTHER')`,
          [documentId],
        ),
      ).rejects.toThrow(/read_as_is_known/);
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
