import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { profileOf } from "./field-profile.js";
import { MockTypedExtractor } from "./mock-typed-extractor.js";
import {
  TYPED_CHROMIUM_STEMS,
  loadTypedFieldCases,
} from "./typed-fields-catalogue.js";
import { TypedFieldsScorer } from "./typed-fields-scorer.js";

// The three pages that Chromium printed, read as they are committed: the test
// never prints again, so it fails when the PDF, the HTML's truth or a rule moves.

const pages = loadTypedFieldCases().filter((c) => c.set === "chromium");

describe("the three committed Chromium-printed pages", () => {
  it("are the three of the catalogue, one for each type", () => {
    expect(pages.map((c) => c.id.split("/").at(-1))).toEqual([
      ...TYPED_CHROMIUM_STEMS,
    ]);
    expect(pages.map((c) => c.type)).toEqual([
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ]);
  });

  it.each(TYPED_CHROMIUM_STEMS.map((stem, i) => [stem, i] as const))(
    "%s is read at its truth, every field it prints",
    async (_stem, i) => {
      const page = pages[i];
      if (page === undefined) throw new Error(`no page ${String(i)}`);
      const given = await new MockTypedExtractor().extract(
        page.pdfPath,
        page.type,
      );
      const { score, readNotScored } = new TypedFieldsScorer(
        profileOf(page.type),
      ).score(page.truth, given);
      const wrong = score.fields.filter((f) => f.verdict !== "correct");
      expect(wrong.map((f) => f.id)).toEqual([]);
      expect(score.invented).toEqual([]);
      expect(readNotScored).toEqual([]);
    },
    60_000,
  );

  it("carry the line Synthetic demo data in the page, the truth and the PDF's name", () => {
    for (const stem of TYPED_CHROMIUM_STEMS) {
      const dir = EVAL_FOLDERS.chromium;
      expect(readFileSync(resolve(dir, `${stem}.html`), "utf8")).toContain(
        "Synthetic demo data",
      );
      const truth = JSON.parse(
        readFileSync(resolve(dir, `${stem}.truth.json`), "utf8"),
      ) as { label: string; file: string };
      expect(truth.label).toBe("Synthetic demo data");
      expect(truth.file).toBe(`${stem}.pdf`);
    }
  });
});
