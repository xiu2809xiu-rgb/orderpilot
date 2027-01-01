import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectLeftOut,
  expectNone,
  expectSearches,
} from "../testing/spark-asked.contract.js";

describe("a number that a question names", () => {
  it("is a PO number in every spelling, kept as it was typed", () => {
    expectSearches([
      ["Find PO-4500123", { search: "PO-4500123" }],
      ["Find PO 4500123", { search: "PO 4500123" }],
      ["Find P.O. 4500123", { search: "PO 4500123" }],
      ["Find P.O.4500123", { search: "P.O.4500123" }],
      ["Find po4500123", { search: "po4500123" }],
      ["Find PO#4500123", { search: "PO#4500123" }],
      ["Find PO# 4500123", { search: "PO 4500123" }],
      ["Find PO: 4500123", { search: "PO 4500123" }],
      ["Find PO No. 4500123", { search: "PO 4500123" }],
      ["Find purchase order number 4500123", { search: "PO 4500123" }],
      ["Find PO 4500 123", { search: "PO 4500 123" }],
      ["Find PO PO-BD-4380", { search: "PO-BD-4380" }],
      ["Find PO BD 4380", { search: "PO BD 4380" }],
      ["Find po bd4380", { search: "PO bd4380" }],
      ["Find PO ref 4500123", { search: "PO 4500123" }],
      ["Find PO-4500123's papers", { search: "PO-4500123" }],
    ]);
  });

  it("ends with its own digits, and takes none of a date beside it", () => {
    const day = (date: string) => ({
      documentDateFrom: date,
      documentDateTo: date,
    });
    expectSearches([
      [
        "Is there a packing list for PO 4500 123 yet?",
        { search: "PO 4500 123", type: "PACKING_LIST" },
      ],
      [
        "Find PO 4500123 14 December 2026",
        { search: "PO 4500123", ...day("2026-12-14") },
      ],
      [
        "Find the PO 18 December 2026",
        { type: "CUSTOMER_PO", ...day("2026-12-18") },
      ],
    ]);
  });

  it("ends before a count, and two of them in one word are two", () => {
    const [one, two] = [{ search: "PO 4500123" }, { search: "4500124" }];
    expectSearches([
      ["PO 4500123 200 pcs", one],
      ["PO 4500123/4500124", one, two],
      ["PO 4500123 / 4500124", one, two],
      ["the papers of SO-20261202-0001", { search: "SO-20261202-0001" }],
      ["Find INV-20261202-00001", { search: "INV-20261202-00001" }],
    ]);
    expectLeftOut([["PO 4500123 200 pcs", "200 pcs"]]);
  });

  it("is the first of several, when it is said from which one to which", () => {
    const type = "CUSTOMER_PO";
    for (const [question, rest] of [
      ["POs 4500123 to 4500125", "to 4500125"],
      ["POs 4500123 - 4500125", "- 4500125"],
      ["POs 4500123-4500125", "- 4500125"],
      ["the POs from 4500123 till 4500125", "till 4500125"],
    ] as const) {
      expectSearches([[question, { search: "4500123", type }]]);
      expectLeftOut([[question, rest]]);
    }
  });

  it("alone is looked for in every kind of paper, and with a kind in that one", () => {
    expectSearches([
      ["PO 4500123", { search: "PO 4500123" }],
      ["PO-4500123?", { search: "PO-4500123" }],
      [
        "the packing list for PO 4500123",
        { search: "PO 4500123", type: "PACKING_LIST" },
      ],
      [
        "Which invoice belongs to PO-4500123?",
        { search: "PO-4500123", type: "SALES_INVOICE" },
      ],
    ]);
  });

  it("may be any other number, a part in pieces, or the name of a file", () => {
    const type = "SALES_INVOICE";
    expectSearches([
      ["Which invoices have 8802314?", { search: "8802314", type }],
      ["Invoice# 88020", { search: "88020", type }],
      ["inv 88020", { search: "88020", type }],
      ["the invoice number 88020", { search: "88020", type }],
      [
        "Show the packing list PK-5512",
        { search: "PK-5512", type: "PACKING_LIST" },
      ],
      ["Any documents with HX-MK-750B on them?", { search: "HX-MK-750B" }],
      [
        "Which invoices have part number HX MK 750B?",
        { search: "HX MK 750B", type },
      ],
      ["Which invoices have part HX MK 750B?", { search: "HX MK 750B", type }],
      ["Which part is on invoice 88020?", { search: "88020", type }],
      ["purchase orders 4500123", { search: "4500123", type: "CUSTOMER_PO" }],
      ["the documents for order SO-0051", { search: "SO-0051" }],
      ["Find scan_0032.pdf", { search: "scan_0032.pdf" }],
      ["i cant find december.pdf anymore", { search: "december.pdf" }],
    ]);
    // Letters alone are no part that a search can tell from a word, and a date beside them is none of it.
    expectNone([
      "Which invoices have part HX?",
      "Find the invoices for part HX",
      "Find the invoices for part HX December 2026",
    ]);
  });

  it("asks for a paper without its kind only when nothing more is said of it", () => {
    expectSearches([
      ["Find PK-5512", { search: "PK-5512" }],
      ["HX-MK-750B", { search: "HX-MK-750B" }],
      ["PK-5512 from Quillon", { search: "PK-5512 Quillon" }],
      [
        "Find PK-5512 from Quillon Trading",
        { search: "PK-5512 Quillon Trading" },
      ],
    ]);
    expectNone([
      "What is 2FA?",
      "What does error 404 mean?",
      "What is the stock of HX-MK-750B?",
      "How many HX-MK-750B do we have?",
      "Do we have HX-MK-750B?",
      "Is PK-5512 from Quillon overdue?",
      "got enough KV-DP-144 to cover a PO for 200 pcs?",
    ]);
  });

  it("is no count, no amount, no page and no year", () => {
    expectSearches([
      ["Show me my last 3 invoices", { type: "SALES_INVOICE" }],
      ["What is on page 2 of PK-5512?", { search: "PK-5512" }],
    ]);
    const ofQuillon = { search: "Quillon", type: "SALES_INVOICE" } as const;
    for (const [question, leftOut] of [
      ["Which invoices from Quillon are over 5000?", "over 5000"],
      ["Which invoices from Quillon are over 5000 USD?", "over 5000 USD"],
      ["Invoices from Quillon, 5000 dollars", "5000 dollars"],
      ["Invoices from Quillon with a 24-inch monitor", "24-inch monitor"],
      ["Show me the 120 invoices from Quillon", undefined],
      ["Invoices of 5000 USD from Quillon", "5000 USD"],
      ["Find the invoice for 1500 units from Quillon", "1500 units"],
    ] as const) {
      expectSearches([[question, ofQuillon]]);
      expectLeftOut([[question, ...(leftOut ? [leftOut] : [])]]);
    }
    expectNone(["Find invoice 2025"]);
  });
});

describe("the order that a question names", () => {
  it("is named by its customer's PO number, in one piece as an order has it", () => {
    for (const [question, no] of [
      ["the packing list for PO-BD-4380", "BD-4380"],
      ["the packing list for po bd 4380", "BD-4380"],
      ["the packing list for PO BD4380", "BD-4380"],
      ["the packing list for P.O. 4380", "4380"],
      ["the packing list for PO#4500123", "4500123"],
      ["the packing list for PO 4500 123", "4500123"],
      ["the packing list for purchase order 4500123", "4500123"],
      ["the packing list for PO-KB-2026-118", "KB-2026-118"],
      ["PO-BD-4380", "BD-4380"],
    ] as const) {
      expect(askedIn(question)?.order, question).toEqual({ by: "po", no });
    }
  });

  it("is named by its own number, which comes before a PO number", () => {
    for (const question of [
      "the packing list of so-0051",
      "SO-0051's packing list",
      "the customer PO of SO-0051",
      "the packing list for PO-BD-4380 of SO-0051",
    ]) {
      expect(askedIn(question)?.order, question).toEqual({
        by: "order",
        no: "SO-0051",
      });
    }
  });

  it("is not there for a number that nobody called a PO number", () => {
    for (const question of [
      "the packing list PK-5512",
      "Which invoices have part HX-MK-750B?",
      "Find scan_0032.pdf",
      "the invoice from Quillon",
    ]) {
      expect(askedIn(question), question).not.toBeNull();
      expect(askedIn(question)?.order, question).toBeUndefined();
    }
  });

  it("comes first when it is asked how the order stands, and else its papers do", () => {
    for (const [question, first] of [
      ["What is the status of PO 4500123?", true],
      ["Is PO 4500123 paid?", true],
      ["Has PO-4500123 shipped?", true],
      ["Why is PO 4500123 late?", true],
      ["When is PO 4500123 due?", true],
      ["Any news on PO 4500123?", true],
      ["Any update on PO 4500123?", true],
      ["Which order is PO-BD-4380?", true],
      ["Has the invoice for PO 4500123 been paid?", true],
      ["the invoice for PO 4500123 that is paid", undefined],
      ["the shipping documents for PO 4500123", undefined],
      ["purchase order 4500123", undefined],
      ["Has PO 4500123 been confirmed?", undefined],
      ["the documents of the order with PO 4500123", undefined],
    ] as const) {
      expect(askedIn(question)?.order?.no, question).toMatch(/4500123|BD-4380/);
      expect(askedIn(question)?.orderFirst, question).toBe(first);
    }
    // With no order named, it is asked how the upload stands.
    const ofAnUpload = askedIn("What is the status of my last upload?");
    expect(ofAnUpload?.then).toBe("read-newest");
    expect(ofAnUpload).not.toHaveProperty("orderFirst");
  });
});
