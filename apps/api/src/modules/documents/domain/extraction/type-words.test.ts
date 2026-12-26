import { describe, expect, it } from "vitest";
import { OTHER_TITLES } from "./po-rule-words.js";
import {
  OTHER_TITLE_PHRASES,
  TITLE_REFERENCE_WORDS,
  TITLE_TOKENS,
  TYPE_PHRASES,
  isTitle,
  namedTypesOf,
  titleOf,
  wordsOfText,
} from "./type-words.js";

describe("the words that name a type", () => {
  it("finds every phrase as whole words after folding", () => {
    for (const [type, phrases] of Object.entries(TYPE_PHRASES)) {
      for (const phrase of phrases) {
        expect(namedTypesOf(phrase.toUpperCase()), phrase).toEqual([type]);
        expect(namedTypesOf(`Your ${phrase}, no. 12`), phrase).toEqual([type]);
      }
    }
  });

  it("never finds a phrase inside a longer word", () => {
    expect(namedTypesOf("invoices")).toEqual([]);
    expect(namedTypesOf("prepacking listing")).toEqual([]);
    expect(namedTypesOf("awbs")).toEqual([]);
  });

  it("reads pro-forma invoice as a proforma invoice and not as an invoice too", () => {
    expect(namedTypesOf("Pro-forma invoice")).toEqual(["PROFORMA_INVOICE"]);
    expect(namedTypesOf("PROFORMA INVOICE")).toEqual(["PROFORMA_INVOICE"]);
    expect(namedTypesOf("Proforma")).toEqual(["PROFORMA_INVOICE"]);
  });

  it("names no type for a bare PO, a P.O. Box, PO No., PO number or Customer PO", () => {
    for (const text of [
      "P.O. Box 123",
      "PO No. 4926",
      "PO number",
      "Customer PO",
      "Your PO",
    ]) {
      expect(namedTypesOf(text), text).toEqual([]);
    }
  });

  it("names two types for a combined title", () => {
    expect(namedTypesOf("Commercial invoice / packing list")).toEqual([
      "SALES_INVOICE",
      "PACKING_LIST",
    ]);
  });

  it("names the four papers of the boxed PO's terms sentence", () => {
    expect(
      namedTypesOf(
        "Quote our PO number on the packing list, the invoice and the airway bill or bill of lading.",
      ),
    ).toEqual(["PACKING_LIST", "SALES_INVOICE", "AWB", "BILL_OF_LADING"]);
  });

  it("folds with NFKC and treats other characters as separators", () => {
    expect(wordsOfText("ＰＵＲＣＨＡＳＥ\u2014ORDER")).toEqual([
      "purchase",
      "order",
    ]);
    expect(namedTypesOf("PURCHASE\u00a0ORDER")).toEqual(["CUSTOMER_PO"]);
  });

  it("keeps every title of the PO rule reader's list as a phrase for a type other than a customer PO", () => {
    for (const title of OTHER_TITLES) {
      const named = namedTypesOf(title);
      expect(named.length, title).toBe(1);
      expect(named, title).not.toContain("CUSTOMER_PO");
    }
  });
});

describe("the title test", () => {
  it("passes the titles of the types", () => {
    expect(titleOf("PURCHASE ORDER")).toBe("CUSTOMER_PO");
    expect(titleOf("Purchase order no. PO-LK-4926")).toBe("CUSTOMER_PO");
    expect(titleOf("PURCHASE ORDER LISTING")).toBe("CUSTOMER_PO");
    expect(titleOf("Pro-forma invoice")).toBe("PROFORMA_INVOICE");
    expect(titleOf("COMMERCIAL INVOICE")).toBe("SALES_INVOICE");
    expect(titleOf("PACKING LIST")).toBe("PACKING_LIST");
    expect(titleOf("AIR WAYBILL")).toBe("AWB");
    expect(titleOf("BILL OF LADING")).toBe("BILL_OF_LADING");
  });

  it("gives OTHER for a title that names none of the six", () => {
    for (const phrase of OTHER_TITLE_PHRASES) {
      expect(titleOf(phrase.toUpperCase()), phrase).toBe("OTHER");
    }
  });

  it("refuses what is not a title", () => {
    for (const text of [
      "Invoice to",
      "Invoice date 30 Oct 2026",
      "PO number",
      "Invoice/packing list",
      "Please send the packing list with the goods",
      "",
      "   ",
    ]) {
      expect(isTitle(text), text).toBe(false);
    }
  });

  it("accepts each allowed word after the phrase, and a token with a digit", () => {
    for (const word of TITLE_REFERENCE_WORDS) {
      expect(isTitle(`Packing list ${word}`), word).toBe(true);
    }
    expect(isTitle("Packing list 4711")).toBe(true);
    expect(isTitle("Packing list PL-2026-12")).toBe(true);
    expect(isTitle("Packing list copy")).toBe(false);
  });

  it("refuses a sixth token", () => {
    expect(TITLE_TOKENS).toBe(5);
    expect(isTitle("Purchase order no 1 2")).toBe(true);
    expect(isTitle("Purchase order no 1 2 3")).toBe(false);
  });

  it("gives the same answer for the same input", () => {
    for (const text of ["PURCHASE ORDER", "Invoice to", "Pro forma invoice"]) {
      expect(titleOf(text)).toBe(titleOf(text));
    }
  });
});
