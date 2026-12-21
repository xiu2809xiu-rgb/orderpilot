import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

// The migration's own file, run as the deploy would run it (ADR 0090). Reading
// the SQL, not copying it, means this test fails if the file stops doing its job.
const COLUMNS_SQL = readFileSync(
  new URL(
    "../../prisma/migrations/20261217090100_document_deleted_columns/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

const USER = "00000000-0000-4000-8000-0000000000a1";
const SCOPE = `user:${USER}`;

describe("the migration that adds the deleted upload's columns (ADR 0090)", () => {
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

  /** A row of the old shape, or (with `tombstone`) of the new one. */
  const insert = (
    sha: string,
    objectKey: string,
    status: string,
    tombstone = false,
  ): Promise<pg.QueryResult> =>
    client.query(
      tombstone
        ? `INSERT INTO "Document"
             ("id","fileName","byteSize","sha256","objectKey","status","attested","uploadedById","dedupeScope","updatedAt","deletedAt","deleteReasonCode","deletedById")
           VALUES (gen_random_uuid(), '', 1000, $1, $2, $3::"DocumentStatus", false, $4, $5, now(), now(), 'PERSON', $4)`
        : `INSERT INTO "Document"
             ("id","fileName","byteSize","sha256","objectKey","status","attested","uploadedById","dedupeScope","updatedAt")
           VALUES (gen_random_uuid(), 'a.pdf', 1000, $1, $2, $3::"DocumentStatus", false, $4, $5, now())`,
      [sha, objectKey, status, USER, SCOPE],
    );

  it("keeps the rows that were there, adds the columns empty, and holds the status, the time, the person and the reason together", async () => {
    // DDL is transactional: take the new columns away, put a row of the old shape in, run the file, and undo it all.
    await client.query("BEGIN");
    try {
      await client.query(`
        ALTER TABLE "Document"
          DROP CONSTRAINT "Document_deleted_iff_dated",
          DROP CONSTRAINT "Document_delete_reason_is_known",
          DROP COLUMN "deletedAt",
          DROP COLUMN "deletedById",
          DROP COLUMN "deleteReasonCode"`);
      await insert(
        "a".repeat(64),
        "documents/2026/12/old-1.pdf",
        "NEEDS_REVIEW",
      );
      await insert("b".repeat(64), "documents/2026/12/old-2.pdf", "REFUSED");

      await client.query(COLUMNS_SQL);

      const { rows } = await client.query<{
        status: string;
        deletedAt: Date | null;
        deletedById: string | null;
        deleteReasonCode: string | null;
      }>(
        `SELECT "status"::text AS status, "deletedAt", "deletedById", "deleteReasonCode"
           FROM "Document" ORDER BY "objectKey"`,
      );
      expect(rows).toEqual([
        {
          status: "NEEDS_REVIEW",
          deletedAt: null,
          deletedById: null,
          deleteReasonCode: null,
        },
        {
          status: "REFUSED",
          deletedAt: null,
          deletedById: null,
          deleteReasonCode: null,
        },
      ]);

      const refuses = async (
        sql: string,
        constraint: string,
      ): Promise<void> => {
        await client.query("SAVEPOINT attempt");
        await expect(client.query(sql)).rejects.toThrow(constraint);
        await client.query("ROLLBACK TO SAVEPOINT attempt");
      };
      const update = (set: string) =>
        `UPDATE "Document" SET ${set} WHERE "objectKey" = 'documents/2026/12/old-1.pdf'`;
      await refuses(
        update(`"status" = 'DELETED'`),
        "Document_deleted_iff_dated",
      );
      await refuses(
        update(`"deletedAt" = now()`),
        "Document_deleted_iff_dated",
      );
      await refuses(
        update(
          `"status" = 'DELETED', "deletedAt" = now(), "deleteReasonCode" = 'PERSON'`,
        ),
        "Document_delete_reason_is_known",
      );
      await refuses(
        update(
          `"status" = 'DELETED', "deletedAt" = now(), "deleteReasonCode" = 'RETENTION', "deletedById" = '${USER}'`,
        ),
        "Document_delete_reason_is_known",
      );
      await refuses(
        update(
          `"status" = 'DELETED', "deletedAt" = now(), "deleteReasonCode" = 'SOMEONE', "deletedById" = '${USER}'`,
        ),
        "Document_delete_reason_is_known",
      );
      // The two whole shapes are accepted.
      await client.query(
        update(
          `"status" = 'DELETED', "deletedAt" = now(), "deleteReasonCode" = 'PERSON', "deletedById" = '${USER}'`,
        ),
      );
      await client.query(
        `UPDATE "Document" SET "status" = 'DELETED', "deletedAt" = now(), "deleteReasonCode" = 'RETENTION' WHERE "objectKey" = 'documents/2026/12/old-2.pdf'`,
      );
    } finally {
      await client.query("ROLLBACK");
    }
  });

  it("lets the same file be a tombstone and a new unfinished upload, because the unique index names the unfinished statuses", async () => {
    const sha = "c".repeat(64);
    await client.query("BEGIN");
    try {
      await insert(sha, "documents/2026/12/t-1.pdf", "DELETED", true);
      await insert(sha, "documents/2026/12/t-2.pdf", "DELETED", true);
      await insert(sha, "documents/2026/12/new.pdf", "UPLOADED");
      const { rows } = await client.query<{ count: string }>(
        `SELECT count(*) FROM "Document" WHERE "sha256" = $1`,
        [sha],
      );
      expect(rows[0]?.count).toBe("3");
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
