import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isRefusalAction } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";

// The audit viewer's "Refusals only", the refused actions on Home and the log
// under a record know a refusal by how its action ends. Five names of the
// document routes ended another way, so the trail held those refusals and none
// of the three knew them (#756). This reads the source of the API for every
// quoted name with a dot and "refus" in it, and holds each to the rule.
//
// It is a net and not a proof: it sees neither a name that is put together from
// parts nor a refusal that is called something else, such as "blocked".

const SRC = resolve(import.meta.dirname, "..");
const NAME = /(["'`])([a-z][a-z0-9-]*(?:\.[a-z0-9_-]+)+)\1/g;

function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"));
}

function namesOfRefusals(): string[] {
  const names = new Set<string>();
  for (const path of sourceFiles()) {
    for (const [, , name] of readFileSync(path, "utf8").matchAll(NAME)) {
      if (name && /refus|reuse-detected/.test(name)) names.add(name);
    }
  }
  return [...names].sort();
}

describe("the names of refusals in the audit trail", () => {
  const names = namesOfRefusals();

  it("are found in the source, in each form they have", () => {
    expect(names).toEqual(
      expect.arrayContaining([
        "auth.permission.refused",
        "auth.refresh.reuse-detected",
        "document.delete-refused",
        "document.fields-refused",
        "document.file-refused",
        "document.review-refused",
        "document.upload-refused",
      ]),
    );
  });

  it("are all known as refusals", () => {
    expect(names.filter((name) => !isRefusalAction(name))).toEqual([]);
  });
});
