import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DOCUMENT_STATUSES,
  DOCUMENT_UNFINISHED_STATUSES,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";

const api = resolve(import.meta.dirname, "../../../..");
const migration = readFileSync(
  resolve(api, "prisma/migrations/20261210090000_documents/migration.sql"),
  "utf8",
);
// The statuses a later migration added with ALTER TYPE ... ADD VALUE, in order.
const reading = readFileSync(
  resolve(
    api,
    "prisma/migrations/20261211100000_document_reading/migration.sql",
  ),
  "utf8",
);
// DELETED (ADR 0090) is added at the end of the enum, in a migration of its own.
const deleted = readFileSync(
  resolve(
    api,
    "prisma/migrations/20261217090000_document_deleted_status/migration.sql",
  ),
  "utf8",
);
const schema = readFileSync(resolve(api, "prisma/schema/ai.prisma"), "utf8");

/** The words between the quotes of the first IN (...) list after `marker`. */
function quotedList(text: string, marker: string): string[] {
  const start = text.indexOf(marker);
  if (start === -1) throw new Error(`${marker} is not in the file`);
  const open = text.indexOf("(", text.indexOf(" IN ", start));
  const close = text.indexOf(")", open);
  return [...text.slice(open, close).matchAll(/'([A-Z_]+)'/g)].map(
    (m) => m[1] ?? "",
  );
}

describe("the statuses of the partial unique index", () => {
  it("are the unfinished statuses of @orderpilot/shared, in the same order", () => {
    expect(
      quotedList(migration, "Document_one_unfinished_per_file_and_scope"),
    ).toEqual([...DOCUMENT_UNFINISHED_STATUSES]);
  });

  it("make the enum of the database the statuses of @orderpilot/shared", () => {
    const enumBody = /enum DocumentStatus \{([^}]*)\}/.exec(schema)?.[1] ?? "";
    const names = enumBody
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^[A-Z_]+$/.test(line));
    expect(names).toEqual([...DOCUMENT_STATUSES]);
    const created = /CREATE TYPE "DocumentStatus" AS ENUM \(([^)]*)\)/.exec(
      migration,
    )?.[1];
    const fromMigrations = [...(created ?? "").matchAll(/'([A-Z_]+)'/g)].map(
      (m) => m[1] ?? "",
    );
    for (const added of reading.matchAll(
      /ALTER TYPE "DocumentStatus" ADD VALUE '([A-Z_]+)' AFTER '([A-Z_]+)'/g,
    )) {
      fromMigrations.splice(
        fromMigrations.indexOf(added[2] ?? "") + 1,
        0,
        added[1] ?? "",
      );
    }
    for (const added of deleted.matchAll(
      /ALTER TYPE "DocumentStatus" ADD VALUE '([A-Z_]+)';/g,
    )) {
      fromMigrations.push(added[1] ?? "");
    }
    expect(fromMigrations).toEqual([...DOCUMENT_STATUSES]);
  });
});
