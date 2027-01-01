import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { DocumentCabinetRepository } from "../../src/modules/documents/document-cabinet.repository.js";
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

// What a person's search finds is in test/http/documents-search.test.ts. The
// service reads its rows by their scope once more, so a statement that forgot
// the scope would not show there. It has to show here.

/** A document with what was read from it. Each test files its own, under scopes of its own. */
interface Paper {
  readonly name: string;
  readonly readAs?: "CUSTOMER_PO" | "PROFORMA_INVOICE" | "SALES_INVOICE";
  readonly fields?: Readonly<Record<string, string>>;
  readonly parts?: readonly string[];
}

const newScope = () => `user:${randomUUID()}`;

/** The terms of what was typed, word by word. */
const wordsOf = (typed: string) => searchWays(typed).at(-1) ?? [];

describe("the document cabinet's statements", () => {
  let t: TestContext;

  async function file(
    paper: Paper,
    dedupeScope: string,
    id: string = randomUUID(),
  ): Promise<string> {
    const { client } = t.app.get(Database);
    await makeDocument(client, paper.name, { id, dedupeScope });
    const values = [
      ...Object.entries(paper.fields ?? {}).map(([key, value]) => ({
        key,
        value,
      })),
      ...(paper.parts ?? []).map((value, lineIndex) => ({
        key: "lines.partNumber",
        value,
        lineIndex,
      })),
    ];
    await makeExtraction(client, id, paper.readAs ?? "CUSTOMER_PO", values);
    await t.app.get(DocumentFilingService).refresh(id);
    return id;
  }

  const broughtUpBy = (scope: string, typed: string) =>
    t.app.get(DocumentCloseRepository).documentsCloseTo(scope, wordsOf(typed));
  const closeTo = async (scope: string, typed: string) =>
    (await broughtUpBy(scope, typed)).map(({ id }) => id);

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  describe("what comes close", () => {
    it.each<[string, string, Paper]>([
      [
        "a word of the labels",
        "quilon",
        { name: "label", fields: { customerName: "Quillon Trading" } },
      ],
      ["a number in the labels", "4412877", { name: "scan 4412077" }],
      [
        "the short name of a type",
        "pi quilon",
        {
          name: "type",
          readAs: "PROFORMA_INVOICE",
          fields: { customerName: "Quillon Trading" },
        },
      ],
      [
        "a PO number without its marks",
        "PO4500723",
        { name: "po", fields: { poNumber: "PO-4500123" } },
      ],
      [
        "a PO number that is printed without the word",
        "PO-4500723",
        {
          name: "bare",
          readAs: "SALES_INVOICE",
          fields: { poNumber: "4500123" },
        },
      ],
      [
        "the number of a document without its marks",
        "BC20260078",
        {
          name: "number",
          readAs: "SALES_INVOICE",
          fields: { invoiceNumber: "BC/2026/0077" },
        },
      ],
      ["a part number", "HX-MK-750D", { name: "part", parts: ["HX-MK-750B"] }],
    ])(
      "is found by %s, in the scope that is asked and in no other",
      async (_, typed, paper) => {
        const [mine, theirs] = [newScope(), newScope()];
        const own = await file(paper, mine);
        await file(paper, theirs);
        expect(await closeTo(mine, typed)).toEqual([own]);
        expect(await closeTo(newScope(), typed)).toEqual([]);
      },
    );

    it("says by which of the terms a number may have brought a document up, and which numbers it holds", async () => {
      const scope = newScope();
      const id = await file(
        {
          name: "what it is",
          readAs: "PROFORMA_INVOICE",
          fields: { piNumber: "PI-7731", poNumber: "PO-BD-4380" },
          parts: ["HX-MK-750B"],
        },
        scope,
      );
      const numbers = { id, poKey: "pobd4380", documentNoKey: "pi7731" };
      // By its type, by its PO number, and by a part number.
      const typed = "PI PO-BD-4999 HX-MK-750D";
      expect(await broughtUpBy(scope, typed)).toEqual([
        {
          ...numbers,
          byNumber: [1],
          searchText: expect.stringContaining("what it is") as unknown,
        },
      ]);
      const [byNone] = await broughtUpBy(scope, "HX-MK-750D");
      expect(byNone).toMatchObject({ ...numbers, byNumber: [] });
    });

    it("takes no type for another", async () => {
      const scope = newScope();
      const fields = { customerName: "Quillon Trading" };
      await file({ name: "a purchase order", fields }, scope);
      expect(await closeTo(scope, "pi quilon")).toEqual([]);
    });

    it("puts the closest first by the best of its numbers, and the newer id first of two that are alike", async () => {
      const scope = newScope();
      const id = (last: number) =>
        `0198f2c8-0000-7000-a000-00000000000${String(last)}`;
      // One character off, two characters short, and only its beginning.
      const [near, shorter, start] = ["HX-MK-750B", "HX-MK-75", "HX-MK-7"];
      await file({ name: "best", parts: [start, near] }, scope, id(1));
      await file({ name: "middle", parts: [shorter] }, scope, id(2));
      await file({ name: "last", parts: [start] }, scope, id(3));
      await file({ name: "last too", parts: [start] }, scope, id(4));
      expect(await closeTo(scope, "HX-MK-750D")).toEqual([
        id(1),
        id(2),
        id(4),
        id(3),
      ]);
    });

    it("stops at 500 documents", async () => {
      const scope = newScope();
      const { client } = t.app.get(Database);
      const ids = Array.from({ length: 501 }, () => randomUUID());
      await client.document.createMany({
        data: ids.map((id) => ({
          id,
          fileName: "quillon.pdf",
          byteSize: 1000,
          sha256: createHash("sha256").update(id).digest("hex"),
          objectKey: `documents/2026/12/${id}.pdf`,
          status: "NEEDS_REVIEW" as const,
          attested: false,
          uploadedById: FILING_USER,
          dedupeScope: scope,
        })),
      });
      await client.documentFiling.createMany({
        data: ids.map((documentId) => ({
          documentId,
          storedById: FILING_USER,
          dedupeScope: scope,
          searchText: "quillon.pdf",
        })),
      });
      expect(await closeTo(scope, "quilon")).toHaveLength(500);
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
      const scope = newScope();
      await file({ name: "limits", parts: ["HX-MK-750B"] }, scope);
      const [row] = await t.app.get(Database).client.$queryRaw<
        { alike: number }[]
      >`SELECT similarity('hxmk31', 'hxmk750b')::float8 AS alike`;
      expect(row?.alike).toBeGreaterThan(0.3);
      expect(row?.alike).toBeLessThan(0.4);
      expect(await closeTo(scope, "HX-MK-31")).toEqual([]);
    });
  });

  describe("the part numbers that a row names", () => {
    const parts = ["HX-MK-7", "HX-MK-750B"];

    it("are those that hold a term, of the documents that are asked and of no other", async () => {
      const scope = newScope();
      const id = await file({ name: "asked", parts }, scope);
      await file({ name: "not asked", parts }, scope);
      const cabinet = t.app.get(DocumentCabinetRepository);
      expect(await cabinet.partsHolding([id], wordsOf("mk-75"))).toEqual(
        new Map([[id, ["HX-MK-750B"]]]),
      );
    });

    it("are those that come close to a term, the closest first, of the documents that are asked and of no other", async () => {
      const scope = newScope();
      const id = await file({ name: "asked again", parts }, scope);
      await file({ name: "not asked either", parts }, scope);
      const close = t.app.get(DocumentCloseRepository);
      expect(await close.partsCloseTo([id], wordsOf("HX-MK-750D"))).toEqual(
        new Map([[id, ["HX-MK-750B", "HX-MK-7"]]]),
      );
    });

    it("are none when no term is long enough to mean a number", async () => {
      const id = await file({ name: "marks alone", parts }, newScope());
      const terms = wordsOf("--");
      expect(terms.map((term) => term.key)).toEqual([null]);
      const close = t.app.get(DocumentCloseRepository);
      const cabinet = t.app.get(DocumentCabinetRepository);
      expect(await close.partsCloseTo([id], terms)).toEqual(new Map());
      expect(await cabinet.partsHolding([id], terms)).toEqual(new Map());
    });
  });
});
