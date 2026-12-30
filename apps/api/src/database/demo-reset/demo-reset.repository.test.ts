import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Database } from "../database.js";
import { DemoResetRepository } from "./demo-reset.repository.js";

const schema = resolve(import.meta.dirname, "../../../prisma/schema");

/** The models whose rows name a file in the store, by the field they all use. */
function modelsWithFiles(): string[] {
  return readdirSync(schema)
    .filter((name) => name.endsWith(".prisma"))
    .flatMap((name) =>
      readFileSync(resolve(schema, name), "utf8")
        .split(/^model /m)
        .slice(1),
    )
    .filter((text) => /^\s+objectKey\s/m.test(text.split(/^\}/m)[0] ?? ""))
    .map((text) => text.split(" ")[0] ?? "")
    .map((name) => name.charAt(0).toLowerCase() + name.slice(1));
}

describe("the stored files that a reset of the demo deletes (#731)", () => {
  it("are asked of every table that names one", async () => {
    const asked: string[] = [];
    const client = new Proxy(
      {},
      {
        get: (_all, model) => ({
          findMany: () => {
            asked.push(String(model));
            return Promise.resolve([{ objectKey: `of-${String(model)}` }]);
          },
        }),
      },
    );
    const tables = new DemoResetRepository({ client } as unknown as Database);
    const keys = await tables.fileKeys();

    const models = modelsWithFiles();
    // The reading of the schema files works: it finds at least these two.
    expect(models).toEqual(
      expect.arrayContaining(["document", "profilePicture"]),
    );
    expect(asked.sort()).toEqual([...models].sort());
    expect(keys.sort()).toEqual(models.map((name) => `of-${name}`).sort());
  });
});
