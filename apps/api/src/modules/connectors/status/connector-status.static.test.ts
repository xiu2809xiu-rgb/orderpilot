import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = fileURLToPath(new URL(".", import.meta.url));

describe("the status files never read records", () => {
  const files = readdirSync(here).filter(
    (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
  );

  it("looks at the status sources", () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
  });

  it("calls neither read() nor readTogether(), and never injects the whole connector", () => {
    for (const name of files) {
      const text = readFileSync(join(here, name), "utf8");
      expect(text.includes(".read("), `${name} calls read()`).toBe(false);
      expect(
        text.includes(".readTogether("),
        `${name} calls readTogether()`,
      ).toBe(false);
      expect(
        text.includes("SYSTEM_CONNECTOR"),
        `${name} names SYSTEM_CONNECTOR`,
      ).toBe(false);
    }
  });
});
