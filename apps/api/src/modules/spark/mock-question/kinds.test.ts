import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectNone,
  expectSearches,
} from "../testing/spark-asked.contract.js";

describe("the kind of paper", () => {
  it("is known by each of its names, for one of them and for several", () => {
    for (const [names, type] of [
      [["PO", "POs", "purchase order", "purchase orders"], "CUSTOMER_PO"],
      [
        [
          "PI",
          "PIs",
          "proforma",
          "proformas",
          "pro-forma",
          "proforma invoices",
          "pro-forma invoices",
          "pro forma invoices",
        ],
        "PROFORMA_INVOICE",
      ],
      [
        ["invoice", "invoices", "commercial invoices", "tax invoices"],
        "SALES_INVOICE",
      ],
      [
        [
          "PL",
          "PLs",
          "P/L",
          "packing list",
          "packing lists",
          "packing-lists",
          "packinglist",
          "packing slips",
        ],
        "PACKING_LIST",
      ],
      [
        [
          "AWB",
          "AWBs",
          "air waybills",
          "airway bills",
          "airwaybills",
          "waybills",
        ],
        "AWB",
      ],
      [
        ["BL", "BLs", "B/Ls", "BOLs", "bill of lading", "bills of lading"],
        "BILL_OF_LADING",
      ],
    ] as const) {
      for (const name of names) {
        expectSearches([[`Show me my ${name}`, { type }]]);
      }
    }
  });

  it("is any kind, where only papers are spoken of", () => {
    const words = "document upload file paper scan PDF".split(" ");
    for (const name of words.flatMap((word) => [word, `${word}s`])) {
      expectSearches([[`Show me my ${name}`, {}]]);
    }
    for (const word of words) {
      expectSearches([
        [`Find ${word}s of type packing list`, { type: "PACKING_LIST" }],
      ]);
    }
    expectSearches([
      ["What have we uploaded?", {}],
      ["all the paperwork for PO 4500123", { search: "PO 4500123" }],
    ]);
    expectNone(["Can we see what Priya uploaded?"]);
  });

  it("may stand after the word type or kind, as the filters of the page are called", () => {
    for (const question of [
      "find documents of type packing list",
      "find documents by type packing list",
      "Find documents, type: packing list",
      "Show me uploads of the kind packing list",
    ]) {
      expect(askedIn(question), question).toMatchObject({
        filters: { type: "PACKING_LIST" },
        then: "list",
      });
    }
    expect(askedIn("documents of type packing list in December")).toMatchObject(
      {
        filters: { type: "PACKING_LIST", documentDateFrom: "2026-12-01" },
        then: "list",
      },
    );
  });

  it("is no 'pls' that only says please", () => {
    expectSearches([
      [
        "pls send me the PO from Quillon",
        { search: "Quillon", type: "CUSTOMER_PO" },
      ],
      ["my pls from Quillon", { search: "Quillon", type: "PACKING_LIST" }],
      ["PLs from Quillon", { search: "Quillon", type: "PACKING_LIST" }],
    ]);
  });

  it("is no filter where it is asked what a paper is", () => {
    for (const question of [
      "Is my last upload an invoice?",
      "Show me my last upload. Is it an invoice?",
    ]) {
      expect(askedIn(question), question).toEqual({
        filters: {},
        then: "read-newest",
      });
    }
    expectSearches([
      ["Is the document 88020 an invoice or a PO?", { search: "88020" }],
      [
        "Is there an invoice from Quillon?",
        { search: "Quillon", type: "SALES_INVOICE" },
      ],
    ]);
    expectNone(["Is it an invoice?"]);
  });

  it("is none for a line of a paper: a PO number, an invoice date", () => {
    expectSearches([
      ["What is the PO number on my last invoice?", { type: "SALES_INVOICE" }],
    ]);
    expectNone([
      "What is the invoice number?",
      "Invoice Due Date",
      "PO Number",
    ]);
  });
});

describe("everything of one company", () => {
  it("is papers of every kind, when the company is named", () => {
    expectSearches([
      ["anything from Quillon", { search: "Quillon" }],
      ["Show me everything from Quillon", { search: "Quillon" }],
      ["What do we have from Quillon?", { search: "Quillon" }],
      ["What did Quillon send us?", { search: "Quillon" }],
      [
        "Is there anything from Quillon that still needs checking?",
        { search: "Quillon", state: "needs_review" },
      ],
      ["Is anything still unconfirmed?", { state: "needs_review" }],
    ]);
  });

  it("is no papers when it may be anything else", () => {
    expectNone([
      "Is there anything new?",
      "Show me everything",
      "What is new?",
      "anything dated 14 December?",
      // These may as well be its orders.
      "anything overdue from Quillon",
      "anything on SO-0051?",
    ]);
  });
});
