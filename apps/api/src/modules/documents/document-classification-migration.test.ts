import { readFileSync } from "node:fs";
import {
  CLASSIFIED_DOCUMENT_TYPES,
  DOCUMENT_EVIDENCE_OUTCOMES,
  DOCUMENT_FIELD_CERTAINTIES,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";

// The lists of the migration's CHECKs are text, so a rename in the shared
// package would pass every type check and be refused only by the database.
// This reads them out of the file, so they cannot drift.
const SQL = readFileSync(
  new URL(
    "../../../prisma/migrations/20261222030000_document_classification/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

/** The words of the `IN (...)` list of one named constraint. */
function wordsOf(constraint: string): string[] {
  const start = SQL.indexOf(`"DocumentClassification_${constraint}"`);
  if (start < 0) throw new Error(`No constraint ${constraint} in the file.`);
  const list = /IN \(([^)]*)\)/.exec(SQL.slice(start));
  if (list?.[1] === undefined) throw new Error(`No list in ${constraint}.`);
  return [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1] ?? "");
}

describe("the migration of the document type table (A-1, ADR 0095)", () => {
  it("holds the seven types of the shared list, for the reader's type and the decided one", () => {
    expect(wordsOf("type_is_known")).toEqual([...CLASSIFIED_DOCUMENT_TYPES]);
    expect(wordsOf("decided_type_is_known")).toEqual([
      ...CLASSIFIED_DOCUMENT_TYPES,
    ]);
  });

  it("holds the five evidence words a type can have: a field's outcomes without not_printed", () => {
    expect(wordsOf("evidence_is_known")).toEqual(
      DOCUMENT_EVIDENCE_OUTCOMES.filter((word) => word !== "not_printed"),
    );
  });

  it("holds the three certainty words", () => {
    expect(wordsOf("certainty_is_known")).toEqual([
      ...DOCUMENT_FIELD_CERTAINTIES,
    ]);
  });
});
