import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { readEvalTruth, readTypeTruth } from "./eval-truth.js";

describe("the type of a truth file", () => {
  it("is read from a full demo truth file, with its layout", () => {
    const json = readFileSync(
      join(EVAL_FOLDERS.demo, "pi-so-0051.json"),
      "utf8",
    );
    expect(readTypeTruth(json)).toEqual({
      documentType: "PROFORMA_INVOICE",
      layout: expect.any(String) as string,
    });
  });

  it("is read from the small file of a fixture, which has no layout", () => {
    expect(
      readTypeTruth('{"label":"Synthetic demo data","documentType":"AWB"}'),
    ).toEqual({ documentType: "AWB", layout: undefined });
  });

  it("refuses a file with no type", () => {
    expect(() => readTypeTruth('{"layout":"table","fields":[]}')).toThrow();
  });

  it("refuses a type outside the seven, even one of the app's other document types", () => {
    for (const type of ["CREDIT_NOTE", "po", "", "CUSTOMER_PO "]) {
      expect(() =>
        readTypeTruth(JSON.stringify({ documentType: type })),
      ).toThrow();
    }
  });

  it("leaves the field truth as it was: a PI's file still has fields the scorer would not know", () => {
    const json = readFileSync(
      join(EVAL_FOLDERS.demo, "po-table-so-0115.json"),
      "utf8",
    );
    expect(readEvalTruth(json).fields.length).toBeGreaterThan(0);
  });
});
