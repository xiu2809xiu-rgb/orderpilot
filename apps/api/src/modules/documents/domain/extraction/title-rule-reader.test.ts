import { describe, expect, it } from "vitest";
import {
  promptPagesOf,
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import type { IndexedPage } from "../text-layer.js";
import { TitleRuleReader } from "./title-rule-reader.js";

const reader = new TitleRuleReader();

const read = (pages: IndexedPage[]) => reader.read(promptPagesOf(pages));

const TERMS =
  "Quote our PO number on the packing list, the invoice and the airway bill or bill of lading.";

describe("the Mock AI's title reader", () => {
  it.each([
    ["PURCHASE ORDER", "CUSTOMER_PO"],
    ["PROFORMA INVOICE", "PROFORMA_INVOICE"],
    ["COMMERCIAL INVOICE", "SALES_INVOICE"],
    ["PACKING LIST", "PACKING_LIST"],
    ["AIR WAYBILL", "AWB"],
    ["BILL OF LADING", "BILL_OF_LADING"],
    ["QUOTATION", "OTHER"],
  ] as const)(
    "reads %s as %s, citing the title piece as clear",
    (title, type) => {
      expect(
        read(rulePages([[[8, "Quillon Bay Traders Ltd"]], [[8, title]]])),
      ).toEqual({
        type,
        title: { found: true, text: title, at: ["s2"] },
        certainty: "clear",
      });
    },
  );

  it("S16: the first title decides, with the terms sentence and 'Invoice to' above the PO title on page 1", () => {
    const answer = read(
      rulePages([
        [[8, TERMS]],
        [[8, "Invoice to"]],
        [[8, "PURCHASE ORDER"]],
        [[8, "Packing list number PL-1"]],
      ]),
    );
    expect(answer.type).toBe("CUSTOMER_PO");
    expect(answer.title).toEqual({
      found: true,
      text: "PURCHASE ORDER",
      at: ["s3"],
    });
  });

  it("gives OTHER, unsure, for the boxed PO's page 2 sentence alone", () => {
    expect(read(rulePages([[[8, TERMS]]]))).toEqual({
      type: "OTHER",
      title: { found: false, text: "", at: [] },
      certainty: "unsure",
    });
  });

  it("reads a PI with 'PI number' and 'PO number' under its title as a PI", () => {
    const rows: RuleRowSpec[] = [
      [[8, "PROFORMA INVOICE"]],
      [
        [8, "PI number"],
        [60, "PI-1"],
      ],
      [
        [8, "PO number"],
        [60, "PO-1"],
      ],
    ];
    expect(read(rulePages(rows)).type).toBe("PROFORMA_INVOICE");
  });

  it("cites the title above a 'Packing list number' label, not the label", () => {
    const answer = read(
      rulePages([[[8, "PACKING LIST"]], [[8, "Packing list number"]]]),
    );
    expect(answer.title.at).toEqual(["s1"]);
  });

  it("skips a hidden PURCHASE ORDER above a packing list's title", () => {
    const answer = read(
      rulePages([[[8, "PURCHASE ORDER", "hidden"]], [[8, "PACKING LIST"]]]),
    );
    expect(answer.type).toBe("PACKING_LIST");
    expect(answer.title.at).toEqual(["s2"]);
  });

  it("calls a title on page 2 probable, and no title OTHER, unsure and not found", () => {
    const later = read(rulePages([[[8, "Some words"]], [[8, "PACKING LIST"]]]));
    expect(later.certainty).toBe("clear");
    const onPage2 = read(
      rulePages(
        [[[8, "Some words"]], [[8, "More words"]]],
        [[[8, "PACKING LIST"]]],
      ),
    );
    expect(onPage2).toMatchObject({
      type: "PACKING_LIST",
      certainty: "probable",
    });
    expect(read(rulePages([[[8, "Some words"]]]))).toEqual({
      type: "OTHER",
      title: { found: false, text: "", at: [] },
      certainty: "unsure",
    });
  });

  it("gives the same answer for the same input", () => {
    const pages = rulePages([[[8, TERMS]], [[8, "BILL OF LADING"]]]);
    expect(read(pages)).toEqual(read(pages));
  });
});
