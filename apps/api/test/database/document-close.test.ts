import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { DocumentCloseRepository } from "../../src/modules/documents/document-close.repository.js";
import { DocumentFilingService } from "../../src/modules/documents/document-filing.service.js";
import { searchWays } from "../../src/modules/documents/domain/cabinet-search.js";
import {
  FILING_USER,
  makeDocument,
  makeExtraction,
} from "../support/document-filing-fixtures.js";
import { resetTestData } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

// What the search finds is in test/http/documents-search.test.ts. This is about
// the limits, which pg_trgm keeps as settings of a connection.

const SCOPE = `user:${FILING_USER}`;
/** pg_trgm's own limits. */
const OWN_LIMITS = ["0.6", "0.5", "0.3"];

describe("DocumentCloseRepository", () => {
  const open: TestContext[] = [];
  let id: string;

  /** The app again, with connections that have never met pg_trgm. */
  async function freshApp(): Promise<{
    readonly db: Database;
    readonly close: DocumentCloseRepository;
  }> {
    const t = await createTestContext();
    open.push(t);
    return {
      db: t.app.get(Database),
      close: t.app.get(DocumentCloseRepository),
    };
  }

  const closeTo = (close: DocumentCloseRepository, typed: string) =>
    close.documentsCloseTo(SCOPE, searchWays(typed)[0] ?? []);

  beforeAll(async () => {
    await resetTestData({ seed: false });
    const t = await createTestContext();
    open.push(t);
    const { client } = t.app.get(Database);
    id = await makeDocument(client, "close");
    await makeExtraction(client, id, "CUSTOMER_PO", [
      { key: "poNumber", value: "PO-4500123" },
      { key: "lines.partNumber", value: "HX-MK-750B", lineIndex: 0 },
    ]);
    await t.app.get(DocumentFilingService).refresh(id);
  });
  afterAll(async () => {
    for (const t of open) await t.close();
    await resetTestData();
  });

  // 0.45 on pg_trgm's scale: over our limit for a number, under its own.
  it("goes by our limits from the first search of a connection on", async () => {
    const { close } = await freshApp();
    expect(await closeTo(close, "4500723")).toEqual([id]);
  });

  // 0.33 for the part number: over pg_trgm's own limit, under ours.
  it("does not take for close what only pg_trgm would", async () => {
    const { db, close } = await freshApp();
    const [row] = await db.client.$queryRaw<{ alike: number }[]>`
      SELECT similarity('hxmk31', 'hxmk750b')::float8 AS alike`;
    expect(row?.alike).toBeGreaterThan(0.3);
    expect(row?.alike).toBeLessThan(0.4);
    expect(await closeTo(close, "HX-MK-31")).toEqual([]);
  });

  it("leaves no connection with our limits behind", async () => {
    const { db, close } = await freshApp();
    await closeTo(close, "4500723");
    const seen = await Promise.all(
      Array.from(
        { length: 10 },
        () => db.client.$queryRaw<{ limits: string[] }[]>`
          SELECT ARRAY[word_similarity('a', 'a')::text,
                       current_setting('pg_trgm.word_similarity_threshold'),
                       current_setting('pg_trgm.strict_word_similarity_threshold'),
                       current_setting('pg_trgm.similarity_threshold')] AS limits`,
      ),
    );
    for (const [row] of seen) expect(row?.limits.slice(1)).toEqual(OWN_LIMITS);
  });
});
