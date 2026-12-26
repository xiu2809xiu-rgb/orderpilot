import { readFileSync } from "node:fs";
import { READABLE_DOCUMENT_TYPES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";

// The list of the migration's CHECK is text, so a rename in the shared package
// would pass every type check and be refused only by the database. This reads
// it out of the file, so the two cannot drift (A-2, ADR 0096, S13).
const SQL = readFileSync(
  new URL(
    "../../../prisma/migrations/20261222140000_document_extraction_read_as/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("the migration of the extraction's type (A-2, ADR 0096)", () => {
  it("holds the four readable types of the shared list", () => {
    const start = SQL.indexOf('"DocumentExtraction_read_as_is_known"');
    expect(start).toBeGreaterThan(-1);
    const list = /IN \(([^)]*)\)/.exec(SQL.slice(start));
    const words = [...(list?.[1] ?? "").matchAll(/'([^']+)'/g)].map(
      (m) => m[1] ?? "",
    );
    expect(words).toEqual([...READABLE_DOCUMENT_TYPES]);
  });

  it("gives an old row the word of the PO reader and keeps no default", () => {
    expect(SQL).toContain(
      `ADD COLUMN "readAs" TEXT NOT NULL DEFAULT 'CUSTOMER_PO'`,
    );
    expect(SQL).toContain(`ALTER COLUMN "readAs" DROP DEFAULT`);
  });
});
