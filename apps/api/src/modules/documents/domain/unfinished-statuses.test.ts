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
    expect(
      [...(created ?? "").matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]),
    ).toEqual([...DOCUMENT_STATUSES]);
  });
});
