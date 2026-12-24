import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

// The migration's own file, run as the deploy would run it over documents that
// exist before it. Reading the SQL, not copying it, means this test fails if the
// file stops doing its job.
const MIGRATION_SQL = readFileSync(
  new URL(
    "../../prisma/migrations/20261225120000_document_filing/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

const USER = "00000000-0000-4000-8000-0000000000b1";

const INDEXES = [
  "DocumentFiling_dedupeScope_documentDate_idx",
  "DocumentFiling_storedById_documentDate_idx",
  "DocumentFiling_dedupeScope_docType_idx",
  "DocumentFiling_dedupeScope_customerNo_idx",
  "DocumentFiling_orderNo_idx",
  "DocumentFiling_searchText_trgm_idx",
  "DocumentFiling_poKey_trgm_idx",
  "DocumentFiling_documentNoKey_trgm_idx",
  "DocumentFilingPart_partKey_trgm_idx",
] as const;

const TRIGRAM = INDEXES.filter((name) => name.endsWith("_trgm_idx"));

describe("the filing migration", () => {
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

  async function insertDocument(key: string, status: string): Promise<string> {
    const deleted =
      status === "DELETED"
        ? `, "deletedAt", "deleteReasonCode", "deletedById"`
        : "";
    const deletedValues =
      status === "DELETED" ? `, now(), 'PERSON', '${USER}'` : "";
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "Document"
         ("id","fileName","byteSize","sha256","objectKey","status","attested","uploadedById","dedupeScope","updatedAt"${deleted})
       VALUES (gen_random_uuid(), $1, 1000, $2, $3, '${status}', false, $4, $5, now()${deletedValues})
       RETURNING "id"`,
      [
        ` Synthetic ${key}.PDF `,
        createHash("sha256").update(key).digest("hex"),
        `documents/2026/12/${key}.pdf`,
        USER,
        `user:${USER}`,
      ],
    );
    return rows[0]?.id ?? "";
  }

  it("has both tables and every named index", async () => {
    const { rows } = await client.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE tablename IN ('DocumentFiling', 'DocumentFilingPart')`,
    );
    const found = rows.map((row) => row.indexname);
    for (const name of INDEXES) expect(found).toContain(name);
    const tables = await client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE tablename LIKE 'DocumentFiling%' ORDER BY tablename`,
    );
    expect(tables.rows.map((row) => row.tablename)).toEqual([
      "DocumentFiling",
      "DocumentFilingPart",
    ]);
  });

  it("every trigram index uses gin_trgm_ops", async () => {
    const { rows } = await client.query<{
      indexname: string;
      indexdef: string;
    }>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE indexname = ANY($1::text[])`,
      [TRIGRAM],
    );
    expect(rows).toHaveLength(TRIGRAM.length);
    for (const row of rows) {
      expect(row.indexdef, row.indexname).toContain("USING gin");
      expect(row.indexdef, row.indexname).toContain("gin_trgm_ops");
    }
  });

  it("backfills one row per live document and none for a deleted one", async () => {
    // DDL is transactional: drop the tables, put documents of the old shape in, run the file, and undo it all.
    await client.query("BEGIN");
    try {
      await client.query(`DROP TABLE "DocumentFilingPart", "DocumentFiling"`);
      const live = await insertDocument("live", "NEEDS_REVIEW");
      const gone = await insertDocument("gone", "DELETED");
      const made = await insertDocument("made", "CONFIRMED");
      await client.query(
        `UPDATE "Document" SET "orderNo" = 'SO-1' WHERE "id" = $1`,
        [made],
      );
      const attached = await insertDocument("attached", "NEEDS_REVIEW");
      await client.query(
        `INSERT INTO "SalesOrderAttachment" ("id","orderNo","documentId","attachedById") VALUES (gen_random_uuid(), 'SO-2', $1, $2)`,
        [attached, USER],
      );
      await client.query(
        `INSERT INTO "DocumentClassification"
           ("id","documentId","runNo","mock","model","promptVersion","type","certainty","confidence","evidence","decidedType","decidedById","decidedAt")
         VALUES (gen_random_uuid(), $1, 1, true, 'mock', 'p/1', 'CUSTOMER_PO', 'clear', 0.9, 'exact', 'PACKING_LIST', $2, now())`,
        [live, USER],
      );

      await client.query(MIGRATION_SQL);

      const { rows } = await client.query<{
        documentId: string;
        docType: string | null;
        typeDecided: boolean;
        orderNo: string | null;
        orderLinkKind: string | null;
        searchText: string;
        poNo: string | null;
        valuesConfirmed: boolean;
      }>(`SELECT * FROM "DocumentFiling" ORDER BY "searchText"`);
      expect(rows).toHaveLength(3);
      expect(rows.map((row) => row.documentId)).not.toContain(gone);
      const byId = new Map(rows.map((row) => [row.documentId, row]));
      expect(byId.get(live)).toMatchObject({
        docType: "PACKING_LIST",
        typeDecided: true,
        orderNo: null,
        orderLinkKind: null,
        searchText: "synthetic live.pdf",
        poNo: null,
        valuesConfirmed: false,
      });
      expect(byId.get(made)).toMatchObject({
        docType: null,
        typeDecided: false,
        orderNo: "SO-1",
        orderLinkKind: "MADE_FROM",
      });
      expect(byId.get(attached)).toMatchObject({
        orderNo: "SO-2",
        orderLinkKind: "ATTACHED",
      });
    } finally {
      await client.query("ROLLBACK");
    }
  });

  it("a part key of a near part number is found by similarity", async () => {
    const id = await insertDocument("parts", "NEEDS_REVIEW");
    await client.query(
      `INSERT INTO "DocumentFiling" ("documentId","storedById","dedupeScope","searchText") VALUES ($1, $2, $3, 'parts')`,
      [id, USER, `user:${USER}`],
    );
    await client.query(
      `INSERT INTO "DocumentFilingPart" ("documentId","partNo","partKey") VALUES ($1, 'KX-4410-BLK', 'kx4410blk'), ($1, 'ZZ-1', 'zz1')`,
      [id],
    );
    const { rows } = await client.query<{ partKey: string }>(
      `SELECT "partKey" FROM "DocumentFilingPart" WHERE "partKey" % $1`,
      ["kx4410blkk"],
    );
    expect(rows.map((row) => row.partKey)).toEqual(["kx4410blk"]);
  });

  it("refuses a key that holds a wildcard and a link kind without an order", async () => {
    const id = await insertDocument("checks", "NEEDS_REVIEW");
    const put = (set: string) =>
      client.query(
        `INSERT INTO "DocumentFiling" ("documentId","storedById","dedupeScope","searchText"${set.split("|")[0] ?? ""}) VALUES ($1, $2, $3, 'x'${set.split("|")[1] ?? ""})`,
        [id, USER, `user:${USER}`],
      );
    await expect(put(`,"poKey"|, 'a_b'`)).rejects.toThrow(
      "DocumentFiling_keys_check",
    );
    await expect(put(`,"orderLinkKind"|, 'ATTACHED'`)).rejects.toThrow(
      "DocumentFiling_orderLinkKind_check",
    );
  });

  it("no filing row belongs to a deleted document", async () => {
    const { rows } = await client.query<{ count: string }>(
      `SELECT count(*) FROM "DocumentFiling" AS f JOIN "Document" AS d ON d."id" = f."documentId" WHERE d."status" = 'DELETED'`,
    );
    expect(rows[0]?.count).toBe("0");
  });
});
