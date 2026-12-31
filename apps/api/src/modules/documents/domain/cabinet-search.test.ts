import type { ClassifiedDocumentType } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { searchWays, type CabinetTerm } from "./cabinet-search.js";

const term = (
  text: string,
  over: Partial<Omit<CabinetTerm, "texts">> = {},
): CabinetTerm => ({
  texts: [text],
  key: text.replace(/[^\p{L}\p{N}]/gu, ""),
  type: null,
  atStart: false,
  ...over,
});

/** The words a way looks for, as they were typed. */
const words = (typed: string) =>
  searchWays(typed)
    .at(-1)
    ?.map((one) => one.texts[0]);

/** The types the terms of the last way are another name for. */
const types = (typed: string) =>
  searchWays(typed)
    .at(-1)
    ?.map((one) => one.type);

describe("the ways to look for what was typed", () => {
  it("has one way for one word", () => {
    expect(searchWays("quillon")).toEqual([[term("quillon")]]);
    expect(searchWays("PO-4500123")).toEqual([[term("po-4500123")]]);
  });

  it("looks for several words in one piece first, and then for each of them", () => {
    expect(searchWays("Quillon  Trading ")).toEqual([
      [term("quillon trading")],
      [term("quillon"), term("trading")],
    ]);
  });

  it("splits a number from the marks people put before it", () => {
    for (const typed of ["PO#4500123", "PO: 4500123", "po, 4500123"]) {
      expect(words(typed), typed).toEqual(["po", "4500123"]);
    }
  });

  it("drops the marks around a word and keeps those inside it", () => {
    expect(words('"HX-MK-750B" (Quillon).')).toEqual(["hx-mk-750b", "quillon"]);
    expect(searchWays("(7731)")).toEqual([[term("(7731)")], [term("7731")]]);
  });

  it("leaves out little words that say nothing about a document", () => {
    expect(words("all the documents from Quillon")).toEqual(["quillon"]);
    expect(words("PO no. 4500123")).toEqual(["po", "4500123"]);
    expect(words("invoice number 7731")).toEqual(["invoice", "7731"]);
  });

  it.each(
    "a all an and by document documents file files for from in my no number of on the to with".split(
      " ",
    ),
  )("asks nothing of a document by the little word %s", (little) => {
    expect(words(`${little} quillon`)).toEqual(["quillon"]);
  });

  it("still looks for a little word when nothing else was typed", () => {
    expect(searchWays("from")).toEqual([[term("from")]]);
    expect(searchWays("the file")).toEqual([[term("the file")]]);
  });

  it("asks for each word once, and for ten at most", () => {
    expect(words("Quillon quillon QUILLON trading")).toEqual([
      "quillon",
      "trading",
    ]);
    const many = Array.from({ length: 14 }, (_, at) => `word${String(at)}`);
    expect(words(many.join(" "))).toEqual(many.slice(0, 10));
  });

  it("has a way even for marks alone, which hold no word and no number", () => {
    expect(searchWays("--")).toEqual([[term("--", { key: null })]]);
  });
});

describe("one thing to look for", () => {
  it("counts a plural in the singular as well, at once and not only when the plural finds nothing", () => {
    expect(searchWays("invoices")).toEqual([
      [{ ...term("invoices"), texts: ["invoices", "invoice"] }],
    ]);
    expect(searchWays("Quillon invoices").at(-1)?.[1]?.texts).toEqual([
      "invoices",
      "invoice",
    ]);
  });

  it("counts two letters only where a word or a number begins", () => {
    expect(searchWays("HP")[0]?.[0]?.atStart).toBe(true);
    expect(searchWays("b/l")[0]?.[0]?.atStart).toBe(true);
    // Two digits are how a number ends, and two Chinese characters are a name.
    for (const typed of ["23", "h2", "hpx", "华为"]) {
      expect(searchWays(typed)[0]?.[0]?.atStart, typed).toBe(false);
    }
  });

  it("has no number to compare when less than two letters or digits are left", () => {
    expect(searchWays("c-")[0]?.[0]?.key).toBeNull();
    expect(searchWays("c-1")[0]?.[0]?.key).toBe("c1");
  });
});

describe("what Spectra's staff call a type", () => {
  it.each<[string, ClassifiedDocumentType]>([
    ["purchase order", "CUSTOMER_PO"],
    ["Purchase Orders", "CUSTOMER_PO"],
    ["POs", "CUSTOMER_PO"],
    ["PI", "PROFORMA_INVOICE"],
    ["PIs", "PROFORMA_INVOICE"],
    ["commercial invoice", "SALES_INVOICE"],
    ["tax invoices", "SALES_INVOICE"],
    ["PL", "PACKING_LIST"],
    ["air waybill", "AWB"],
    ["airway bill", "AWB"],
    ["waybills", "AWB"],
    ["BL", "BILL_OF_LADING"],
    ["B/L", "BILL_OF_LADING"],
    ["BOL", "BILL_OF_LADING"],
  ])("%s is one thing to look for, and a %s", (typed, type) => {
    expect(types(typed)).toEqual([type]);
    expect(searchWays(typed)).toHaveLength(1);
  });

  it("knows the name beside other words, wherever it stands", () => {
    expect(words("PI 7731")).toEqual(["pi", "7731"]);
    expect(types("PI 7731")).toEqual(["PROFORMA_INVOICE", null]);
    expect(words("Quillon commercial invoice 7731")).toEqual([
      "quillon",
      "commercial invoice",
      "7731",
    ]);
    expect(types("Quillon commercial invoice 7731")).toEqual([
      null,
      "SALES_INVOICE",
      null,
    ]);
  });

  it("takes half a name for the word it is", () => {
    expect(types("purchase")).toEqual([null]);
    expect(types("commercial 7731")).toEqual([null, null]);
    expect(types("invoice")).toEqual([null]);
  });

  it("never reads a type into all that was typed in one piece", () => {
    expect(searchWays("PI 7731")[0]).toEqual([term("pi 7731")]);
  });
});
