import type { ClassifiedDocumentType } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { searchWays, type CabinetTerm } from "./cabinet-search.js";

/** A term with one way to write it. */
const term = (text: string, over: Partial<CabinetTerm> = {}): CabinetTerm => ({
  texts: [text],
  key: text.replace(/[^\p{L}\p{N}]/gu, ""),
  numbers: [],
  type: null,
  poNumber: null,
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
    expect(searchWays("HX-MK-750B")).toEqual([
      [term("hx-mk-750b", { texts: ["hx-mk-750b", "hxmk750b"] })],
    ]);
  });

  it("looks for several words in one piece first, and then for each of them", () => {
    expect(searchWays("Quillon  Trading ")).toEqual([
      [term("quillon trading")],
      [term("quillon"), term("trading")],
    ]);
    // One word of two characters is enough.
    expect(words("7 PI")).toEqual(["7", "pi"]);
  });

  it("splits a number from the marks people put before it", () => {
    for (const typed of [
      "PO#4500123",
      "PO: 4500123",
      "po, 4500123",
      "PO.4500123",
      "PO No.4500123",
      "P.O.4500123",
    ]) {
      expect(words(typed), typed).toEqual(["po", "4500123"]);
    }
    expect(words("USB3.2 rev B.1")).toEqual(["usb3.2", "rev", "b", "1"]);
  });

  it("drops the marks around a word and keeps those inside it", () => {
    expect(words('"HX-MK-750B" (Quillon).')).toEqual(["hx-mk-750b", "quillon"]);
    expect(searchWays("(7731)")).toEqual([[term("(7731)")], [term("7731")]]);
  });

  it("takes the word before an apostrophe and an s", () => {
    expect(words("Quillon's PO")).toEqual(["quillon", "po"]);
    expect(words("PO\u2019s of Quillon\u2019s")).toEqual(["po", "quillon"]);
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

  it("never looks for single characters alone, because they are in nearly every document", () => {
    for (const typed of ["q.", "#5", "(b)"]) {
      expect(searchWays(typed), typed).toEqual([[term(typed, { key: null })]]);
    }
    expect(searchWays("5 3")).toEqual([[term("5 3")]]);
    // Beside a word one still counts: a document has to hold all that was typed.
    expect(words("Quillon 5")).toEqual(["quillon", "5"]);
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

  it("counts a word without the marks inside it as well", () => {
    expect(searchWays("pro-forma")[0]?.[0]?.texts).toEqual([
      "pro-forma",
      "proforma",
    ]);
    expect(searchWays("purchase order")[0]?.[0]?.texts).toEqual([
      "purchase order",
      "purchaseorder",
    ]);
  });

  it("takes all of it in one piece in no other way than as it was typed", () => {
    // Else "100%" would find a label with a plain 100, and "scan 0031" a file called "scan0031".
    for (const typed of ["100%", "scan 0031", "so 0078", "p.i. 77"]) {
      expect(searchWays(typed)[0], typed).toEqual([term(typed)]);
    }
  });

  it.each<[string, string, readonly string[]]>([
    [
      "an order, which has a day in it",
      "SO202612020001",
      ["so-202612020001", "so-20261202-0001"],
    ],
    ["only its beginning", "so2026120200", ["so-2026120200", "so-20261202-00"]],
    ["the day alone", "SO20261202", ["so-20261202"]],
    ["a customer", "c0036", ["c-0036"]],
    ["one that has its mark", "SO-0078", ["so-0078"]],
    ["digits alone", "202612020001", []],
    ["a part number", "HX750B", []],
    ["a name and a year", "Quillon2026", []],
  ])(
    "says how an order's or a customer's number is filed: %s",
    (_, typed, numbers) => {
      expect(
        searchWays(typed)
          .at(-1)
          ?.map((one) => one.numbers),
      ).toEqual([numbers]);
    },
  );

  it("counts two letters only where a word or a number begins", () => {
    expect(searchWays("HP")[0]?.[0]?.atStart).toBe(true);
    expect(searchWays("b/l")[0]?.[0]?.atStart).toBe(true);
    expect(searchWays("p.o.")[0]?.[0]?.atStart).toBe(true);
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

describe("an abbreviation with a mark after each letter", () => {
  it.each<[string, string, string]>([
    ["P.O.", "po", "p.o"],
    ["P.O", "po", "p.o"],
    ["(A.W.B.)", "awb", "a.w.b"],
    ["P/O", "po", "p/o"],
    ["B/Ls", "bls", "b/ls"],
  ])("%s is the word without them, and as it was typed", (typed, text, own) => {
    const ways = searchWays(typed);
    expect(ways).toHaveLength(1);
    expect(ways[0]?.map((one) => one.texts)).toEqual([[text, own]]);
    expect(ways[0]?.[0]?.key).toBe(text);
  });

  it("is one word among others, and the marks inside a name or a number are not its marks", () => {
    expect(words("P.O. 4500123")).toEqual(["po", "4500123"]);
    expect(words("P.O. No. 4500123")).toEqual(["po", "4500123"]);
    expect(words("Trading S.K.")).toEqual(["trading", "sk"]);
    expect(words("Pte.Ltd bc/2026/77")).toEqual(["pte.ltd", "bc/2026/77"]);
  });
});

describe("a PO number", () => {
  /** Which number each term of a way says is a PO number. */
  const said = (typed: string) =>
    searchWays(typed).map((way) => way.map((one) => one.poNumber));

  it.each([
    "PO 4500123",
    "PO#4500123",
    "P.O. No. 4500123",
    "PO number 4500-123",
    "order 4500123",
    "purchase order 4500123",
  ])("is the number that stands after the word: %s", (typed) => {
    expect(said(typed)).toEqual([["4500123"], ["4500123", null]]);
  });

  it.each(["PO-4500123", "po4500123", "PO/4500/123"])(
    "is what stands after the PO in one word: %s",
    (typed) => {
      expect(said(typed)).toEqual([["4500123"]]);
      expect(said(`(${typed})`)).toEqual([["4500123"], ["4500123"]]);
    },
  );

  it("may have blanks in it, when nothing else was typed", () => {
    expect(said("PO BC 2026 77")).toEqual([
      ["bc202677"],
      [null, null, null, null],
    ]);
  });

  it("is said of the number right after the word, among other words", () => {
    expect(said("Quillon PO 4500123")).toEqual([
      [null],
      [null, "4500123", null],
    ]);
    expect(said("Quillon PO-4500123")).toEqual([[null], [null, "4500123"]]);
    expect(said("PO 4500123 Quillon").at(-1)).toEqual(["4500123", null, null]);
  });

  it("may be the two digits that it ends with", () => {
    expect(said("PO 23")).toEqual([["23"], ["23", null]]);
  });

  it.each([
    ["no number after it", "PO Quillon"],
    ["nothing after it", "PO"],
    ["one digit alone, which is in nearly every number", "PO 5"],
    ["the plural, which is the type", "orders 2026"],
    ["the short plural", "POs 2026"],
    ["another type", "PI 7731"],
    ["a name that begins alike", "Portland-4"],
  ])("is not said by %s", (_, typed) => {
    expect(said(typed).flat().filter(Boolean)).toEqual([]);
  });

  it("leaves the word out before a number of OrderPilot's own, which says itself what it is", () => {
    expect(words("order SO-20261202-0001")).toEqual(["so-20261202-0001"]);
    expect(words("PO so0078")).toEqual(["so0078"]);
    expect(words("order sol-77")).toEqual(["order", "sol-77"]);
    // Any other word before it stays.
    expect(words("Quillon SO-20261202-0001")).toEqual([
      "quillon",
      "so-20261202-0001",
    ]);
  });
});

describe("what people call a type", () => {
  it.each<[string, ClassifiedDocumentType]>([
    ["purchase order", "CUSTOMER_PO"],
    ["Purchase Orders", "CUSTOMER_PO"],
    ["orders", "CUSTOMER_PO"],
    ["POs", "CUSTOMER_PO"],
    ["PI", "PROFORMA_INVOICE"],
    ["PIs", "PROFORMA_INVOICE"],
    ["P.I.", "PROFORMA_INVOICE"],
    ["commercial invoice", "SALES_INVOICE"],
    ["tax invoices", "SALES_INVOICE"],
    ["PL", "PACKING_LIST"],
    ["PLs", "PACKING_LIST"],
    ["air waybill", "AWB"],
    ["airway bill", "AWB"],
    ["airwaybill", "AWB"],
    ["waybills", "AWB"],
    ["BL", "BILL_OF_LADING"],
    ["BLs", "BILL_OF_LADING"],
    ["B/L", "BILL_OF_LADING"],
    ["B/Ls", "BILL_OF_LADING"],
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
    expect(searchWays("PI 7731")[0]?.map((one) => one.type)).toEqual([null]);
    expect(searchWays("commercial invoice 7731")[0]).toEqual([
      term("commercial invoice 7731", {
        key: "commercialinvoice7731",
      }),
    ]);
  });
});
