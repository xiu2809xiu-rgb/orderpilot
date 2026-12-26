import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const modules = fileURLToPath(new URL("../..", import.meta.url));
const src = fileURLToPath(new URL("../../..", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith(".ts") && !path.includes(".test.") ? [path] : [];
  });
}

const rel = (path: string): string => relative(src, path).split(sep).join("/");
const mentioning = (dir: string, word: string): string[] =>
  sources(dir)
    .filter((file) => readFileSync(file, "utf8").includes(word))
    .map(rel)
    .sort();

/** Where a connector may be written to: its port, its adapter and decorator, and the write path. */
const WRITERS = [
  "modules/connectors/business-central/business-central-connector.ts",
  "modules/connectors/business-central/business-central-writes.ts",
  "modules/connectors/caching-connector.ts",
  "modules/connectors/domain/system-connector.ts",
  "modules/connectors/domain/writable-connector.ts",
  "modules/connectors/writes/approval-gate.ts",
  "modules/connectors/writes/connector-write.service.ts",
  "modules/connectors/writes/domain/approved-write.ts",
];

describe("a reader cannot write", () => {
  it("names WritableConnector only in the port, the adapter, the decorator and the write path", () => {
    const found = mentioning(modules, "WritableConnector");
    for (const file of found) expect(WRITERS, file).toContain(file);
    expect(found.length).toBeGreaterThan(3);
  });

  it("keeps the readers of master data away from every write type", () => {
    for (const word of [
      "WritableConnector",
      "isWritable",
      "ApprovedWrite",
      "connectors/writes",
      "ConnectorWriteService",
    ]) {
      expect(mentioning(join(modules, "master-data"), word), word).toEqual([]);
    }
  });

  it("lets nothing but the gate issue a grant", () => {
    // The bare name, so an import under another name is seen too.
    expect(mentioning(src, "issueApprovedWrite")).toEqual([
      "modules/connectors/writes/approval-gate.ts",
      "modules/connectors/writes/domain/approved-write.ts",
    ]);
  });

  it("imports the write module from the app alone", () => {
    expect(mentioning(src, "connector-writes.module.js")).toEqual([
      "app.module.ts",
    ]);
    expect(
      readFileSync(
        join(modules, "master-data", "master-data.module.ts"),
        "utf8",
      ),
    ).not.toContain("ConnectorWritesModule");
  });

  it("makes no route: the write path has no controller", () => {
    const controllers = sources(join(modules, "connectors", "writes")).filter(
      (file) => file.endsWith(".controller.ts"),
    );
    expect(controllers).toEqual([]);
  });

  it("gives the write path no way to the environment", () => {
    for (const file of sources(join(modules, "connectors", "writes"))) {
      expect(readFileSync(file, "utf8"), file).not.toContain("/config/");
    }
  });
});
