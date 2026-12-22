import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { classifiedDocumentTypeSchema } from "@orderpilot/shared";
import { DEMO_LABEL } from "./model.js";
import {
  TYPE_FIXTURES,
  drawTypeFixture,
  generateTypeFixtureFiles,
} from "./type-fixtures.js";

const COMMITTED = resolve(
  import.meta.dirname,
  "../../../apps/api/test/fixtures/documents",
);

describe("the fixtures of the document-type figure", () => {
  it("are the three types the demo does not make, one each", () => {
    expect(TYPE_FIXTURES.map((f) => f.documentType)).toEqual([
      "AWB",
      "BILL_OF_LADING",
      "OTHER",
    ]);
  });

  it("are made again byte for byte as the committed files, with a fixed date", async () => {
    const files = await generateTypeFixtureFiles();
    expect(files).toHaveLength(6);
    for (const file of files) {
      const committed = new Uint8Array(
        readFileSync(resolve(COMMITTED, file.name)),
      );
      expect(
        Buffer.from(file.bytes).equals(Buffer.from(committed)),
        file.name,
      ).toBe(true);
    }
    const pdf = Buffer.from(files[0]?.bytes ?? []).toString("latin1");
    // The creation and modification date are the fixed reference date, not the clock.
    expect(pdf).toContain("D:20261102090000Z");
  });

  it("carry the line Synthetic demo data, and a title that is the first line", () => {
    for (const fixture of TYPE_FIXTURES) {
      const texts = drawTypeFixture(fixture)
        .pages.flat()
        .flatMap((op) => (op.kind === "text" ? [op.text] : []));
      expect(texts[0], fixture.stem).toBe(fixture.title);
      expect(texts, fixture.stem).toContain(DEMO_LABEL);
    }
  });

  it("have a truth file that names the type, and the line Synthetic demo data", () => {
    for (const fixture of TYPE_FIXTURES) {
      const truth = JSON.parse(
        readFileSync(resolve(COMMITTED, `${fixture.stem}.truth.json`), "utf8"),
      ) as { label: string; documentType: string };
      expect(classifiedDocumentTypeSchema.parse(truth.documentType)).toBe(
        fixture.documentType,
      );
      expect(truth.label).toBe(DEMO_LABEL);
    }
  });
});
