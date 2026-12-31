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

// What a near search finds is in test/http/documents-search.test.ts. This is
// about its limits beside those of pg_trgm, which its indexes go by.

describe("DocumentCloseRepository", () => {
  let t: TestContext;
  let id: string;

  const closeTo = (typed: string) =>
    t.app
      .get(DocumentCloseRepository)
      .documentsCloseTo(`user:${FILING_USER}`, searchWays(typed)[0] ?? []);

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
    const { client } = t.app.get(Database);
    id = await makeDocument(client, "close");
    await makeExtraction(client, id, "CUSTOMER_PO", [
      { key: "lines.partNumber", value: "HX-MK-750B", lineIndex: 0 },
    ]);
    await t.app.get(DocumentFilingService).refresh(id);
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  // The function in the statement loads pg_trgm, which brings the settings.
  it("asks no more of the indexes than pg_trgm's own limits do", async () => {
    const [row] = await t.app.get(Database).client.$queryRaw<
      { label: number; number: number }[]
    >`
      SELECT word_similarity('a', 'a') AS loaded,
             current_setting('pg_trgm.word_similarity_threshold')::float8 AS label,
             current_setting('pg_trgm.similarity_threshold')::float8 AS number`;
    expect(row?.label).toBeLessThanOrEqual(0.6);
    expect(row?.number).toBeLessThanOrEqual(0.4);
  });

  it("does not take for close what only pg_trgm would", async () => {
    const [row] = await t.app.get(Database).client.$queryRaw<
      { alike: number }[]
    >`SELECT similarity('hxmk31', 'hxmk750b')::float8 AS alike`;
    expect(row?.alike).toBeGreaterThan(0.3);
    expect(row?.alike).toBeLessThan(0.4);
    expect(await closeTo("HX-MK-31")).toEqual([]);
    expect(await closeTo("HX-MK-750D")).toEqual([id]);
  });
});
