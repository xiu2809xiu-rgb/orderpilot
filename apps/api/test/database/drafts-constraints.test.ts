import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestData, testConfig } from "../support/reset.js";

const PERSON = "00000000-0000-4000-8000-000000000001";

/** Every column a draft needs, as a person's blank draft. A test overrides what it is about. */
const BASE: Record<string, unknown> = {
  kind: "CUSTOMER_ORDER_UPDATE",
  subjectType: "ORDER",
  subjectNo: "SO-20261225-0001",
  customerNo: "C-0001",
  recipient: "c-0001@customers.example.test",
  subject: "Update on your order",
  body: "Your order is being packed.",
  origin: "PERSON",
  status: "DRAFT",
  draftedById: PERSON,
};

const SENT: Record<string, unknown> = {
  status: "SENT",
  sentById: PERSON,
  sentAt: new Date(),
  sentTo: "c-0001@customers.example.test",
  sentSubject: "Update on your order",
  sentBody: "Your order is being packed.",
  sentDigest: "digest",
  sentMessageId: "<draft@example.test>",
};

const DISCARDED: Record<string, unknown> = {
  status: "DISCARDED",
  discardedById: PERSON,
  discardedAt: new Date(),
};

const AI: Record<string, unknown> = {
  origin: "AI",
  aiProvider: "mock",
  aiModel: "mock",
  aiMock: true,
  aiPromptVersion: "draft-message.v1",
  aiTraceId: "trace-1",
};

const REFUSED_FINAL = /cannot be changed or deleted/;

describe("the drafts table", () => {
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

  /** Inserts one row from BASE with the overrides, and returns its id. */
  async function insert(
    overrides: Record<string, unknown> = {},
  ): Promise<string> {
    const id = randomUUID();
    const row = { id, ...BASE, ...overrides };
    const columns = Object.keys(row);
    const names = columns.map((column) => `"${column}"`).join(", ");
    const marks = columns.map((_, i) => `$${String(i + 1)}`).join(", ");
    await client.query(
      `INSERT INTO "Draft" (${names}) VALUES (${marks})`,
      Object.values(row),
    );
    return id;
  }

  it("takes a person's draft and an AI draft", async () => {
    await insert();
    await insert(AI);
  });

  it("refuses a SENT row with no sender, or with no sent text", async () => {
    await expect(insert({ ...SENT, sentById: null })).rejects.toThrow(
      /Draft_sent_columns_check/,
    );
    await expect(insert({ ...SENT, sentBody: null })).rejects.toThrow(
      /Draft_sent_columns_check/,
    );
  });

  it("refuses a sender on a row that is not SENT", async () => {
    await expect(insert({ sentById: PERSON })).rejects.toThrow(
      /Draft_sent_columns_check/,
    );
  });

  it("refuses a DISCARDED row with no person, and a discard reason on a live one", async () => {
    await expect(insert({ ...DISCARDED, discardedById: null })).rejects.toThrow(
      /Draft_discarded_columns_check/,
    );
    await expect(insert({ discardReason: "no longer needed" })).rejects.toThrow(
      /Draft_discarded_columns_check/,
    );
  });

  it("ties the AI columns to the AI origin", async () => {
    await expect(insert({ origin: "AI" })).rejects.toThrow(
      /Draft_ai_columns_check/,
    );
    await expect(insert({ aiTraceId: "trace-2" })).rejects.toThrow(
      /Draft_ai_columns_check/,
    );
  });

  it("refuses a subject with a line break, a subject that is too long, an empty body and version 0", async () => {
    await expect(insert({ subject: "a\r\nBcc: x@y.z" })).rejects.toThrow(
      /Draft_subject_check/,
    );
    await expect(insert({ subject: "x".repeat(151) })).rejects.toThrow(
      /Draft_subject_check/,
    );
    await expect(insert({ body: "" })).rejects.toThrow(/Draft_body_check/);
    await expect(insert({ version: 0 })).rejects.toThrow(/Draft_version_check/);
  });

  it("refuses to change or remove a DISCARDED row", async () => {
    const id = await insert(DISCARDED);
    await expect(
      client.query(`UPDATE "Draft" SET "body" = 'changed' WHERE "id" = $1`, [
        id,
      ]),
    ).rejects.toThrow(REFUSED_FINAL);
    await expect(
      client.query(`DELETE FROM "Draft" WHERE "id" = $1`, [id]),
    ).rejects.toThrow(REFUSED_FINAL);
  });

  it("refuses to change or remove a SENT row, so a sent text cannot change", async () => {
    const id = await insert(SENT);
    await expect(
      client.query(
        `UPDATE "Draft" SET "sentBody" = 'changed' WHERE "id" = $1`,
        [id],
      ),
    ).rejects.toThrow(REFUSED_FINAL);
    await expect(
      client.query(`DELETE FROM "Draft" WHERE "id" = $1`, [id]),
    ).rejects.toThrow(REFUSED_FINAL);
  });

  it("lets a live draft be edited, then discarded, and then nothing more", async () => {
    const id = await insert();
    await client.query(
      `UPDATE "Draft" SET "body" = 'edited', "version" = 2 WHERE "id" = $1`,
      [id],
    );
    await client.query(
      `UPDATE "Draft" SET "status" = 'DISCARDED', "discardedById" = $2,
         "discardedAt" = now(), "version" = 3 WHERE "id" = $1`,
      [id, PERSON],
    );
    await expect(
      client.query(`UPDATE "Draft" SET "status" = 'DRAFT' WHERE "id" = $1`, [
        id,
      ]),
    ).rejects.toThrow(REFUSED_FINAL);
  });

  it("is emptied by the test harness's reset, which truncates", async () => {
    await insert(SENT);
    await resetTestData({ seed: false });
    const { rows } = await client.query(
      `SELECT count(*)::int AS n FROM "Draft"`,
    );
    expect(rows[0]).toEqual({ n: 0 });
  });
});
