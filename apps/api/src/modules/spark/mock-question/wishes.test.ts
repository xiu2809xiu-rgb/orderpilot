import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectLeftOut,
  expectNone,
  expectSearches,
  wantedIn,
} from "../testing/spark-asked.contract.js";

const INVOICE = "SALES_INVOICE";
const LIST = "PACKING_LIST";
const PO = "CUSTOMER_PO";
const NOVEMBER = {
  documentDateFrom: "2026-11-01",
  documentDateTo: "2026-11-30",
} as const;
const DECEMBER = {
  documentDateFrom: "2026-12-01",
  documentDateTo: "2026-12-31",
} as const;

describe("two things in one sentence", () => {
  it("are two searches, because every word of a search has to fit one paper", () => {
    expectSearches([
      [
        "Find PO-4500123 and PO-4500124",
        { search: "PO-4500123" },
        { search: "PO-4500124" },
      ],
      [
        "Find PO 4500123, 4500124",
        { search: "PO 4500123" },
        { search: "4500124" },
      ],
      ["Find PK-5512, PK-5513", { search: "PK-5512" }, { search: "PK-5513" }],
      ["Find PK-5512 or PK-5513", { search: "PK-5512" }, { search: "PK-5513" }],
      [
        "the invoices 88020 and 88021",
        { search: "88020", type: INVOICE },
        { search: "88021", type: INVOICE },
      ],
      [
        "the invoice 88020 and PO 4500123",
        { search: "88020", type: INVOICE },
        { search: "PO 4500123" },
      ],
      [
        "PO 4500123 and its packing list PK-5512",
        { search: "PO 4500123" },
        { search: "PK-5512", type: LIST },
      ],
      [
        "the packing list of SO-0051, like the one of SO-0052",
        { search: "SO-0051", type: LIST },
        { search: "SO-0052" },
      ],
      [
        "invoices from Quillon and Barrow",
        { search: "Quillon", type: INVOICE },
        { search: "Barrow", type: INVOICE },
      ],
      [
        "Quillon and Barrow invoices",
        { search: "Quillon", type: INVOICE },
        { search: "Barrow", type: INVOICE },
      ],
      ["my invoices and packing lists", { type: INVOICE }, { type: LIST }],
      [
        "hamriva PO + the petalon invoice",
        { search: "hamriva", type: PO },
        { search: "petalon", type: INVOICE },
      ],
      [
        "the invoice along with its packing list for PO 4500123",
        { search: "PO 4500123", type: INVOICE },
        { search: "PO 4500123", type: LIST },
      ],
      [
        "the PO from Quillon as well as the packing list",
        { search: "Quillon", type: PO },
        { search: "Quillon", type: LIST },
      ],
    ]);
  });

  it("share what is said once for both of them, and nothing that is one's own", () => {
    expectSearches([
      [
        "the PO and the invoice from Quillon",
        { search: "Quillon", type: PO },
        { search: "Quillon", type: INVOICE },
      ],
      [
        "the invoice from Quillon and its packing list",
        { search: "Quillon", type: INVOICE },
        { search: "Quillon", type: LIST },
      ],
      [
        "the packing lists for PO 4500123 and for PO 7700412",
        { search: "PO 4500123", type: LIST },
        { search: "PO 7700412", type: LIST },
      ],
      [
        "Show me my invoices and Quillon's packing lists",
        { type: INVOICE },
        { search: "Quillon", type: LIST },
      ],
      [
        "the invoices from Quillon and PO 4500123",
        { search: "Quillon", type: INVOICE },
        { search: "PO 4500123" },
      ],
    ]);
  });

  it("are one search where both belong to one paper", () => {
    expectSearches([
      [
        "the packing list that came together with PO 4500123",
        { search: "PO 4500123", type: LIST },
      ],
      [
        "the invoice for PO 4500123 with HX-MK-750B",
        { search: "PO 4500123 HX-MK-750B", type: INVOICE },
      ],
      [
        "the packing list for the PO from Quillon",
        { search: "Quillon", type: LIST },
      ],
      [
        "the invoice and the invoices from Quillon",
        { search: "Quillon", type: INVOICE },
      ],
      ["Find documents, type: packing list", { type: LIST }],
    ]);
  });

  it("are two where the month of the second stands before it", () => {
    const november = { type: INVOICE, ...NOVEMBER } as const;
    expectSearches([
      [
        "Show me PO 7700412 and the November invoices",
        { search: "PO 7700412" },
        november,
      ],
      [
        "the packing list for PO 4500123 and the November invoices",
        { search: "PO 4500123", type: LIST },
        november,
      ],
      [
        "the PIs that need checking, and November's invoices",
        { type: "PROFORMA_INVOICE", state: "needs_review" },
        november,
      ],
      [
        "POs from December and the November invoices",
        { type: PO, ...DECEMBER },
        november,
      ],
      // Here the kind is said once, behind both months.
      [
        "October or December POs",
        {
          type: PO,
          documentDateFrom: "2026-10-01",
          documentDateTo: "2026-10-31",
        },
        { type: PO, ...DECEMBER },
      ],
    ]);
  });

  it("take nothing from each other where both are of one kind, and each is told in its own way", () => {
    expectSearches([
      [
        "the confirmed invoices and the invoices from Quillon",
        { type: INVOICE, state: "confirmed" },
        { search: "Quillon", type: INVOICE },
      ],
      [
        "the invoices from Quillon and the November invoices",
        { search: "Quillon", type: INVOICE },
        { type: INVOICE, ...NOVEMBER },
      ],
      [
        "the packing lists from December and my last packing list",
        { type: LIST, ...DECEMBER },
        { type: LIST },
      ],
      // Both say how they stand, so the company is said once for both.
      [
        "confirmed POs and unconfirmed POs from Quillon",
        { search: "Quillon", type: PO, state: "confirmed" },
        { search: "Quillon", type: PO, state: "needs_review" },
      ],
      // "My last" is one that is meant by itself.
      [
        "the invoices from Quillon and my last packing list",
        { search: "Quillon", type: INVOICE },
        { type: LIST },
      ],
      [
        "my last PO and invoice from Quillon",
        { search: "Quillon", type: PO },
        { search: "Quillon", type: INVOICE },
      ],
    ]);
  });

  it("are joined by 'and/or', by a slash and by a plus as well", () => {
    for (const both of ["and/or", "/", "+"]) {
      expectSearches([
        [
          `the PO ${both} invoice from Quillon`,
          { search: "Quillon", type: PO },
          { search: "Quillon", type: INVOICE },
        ],
      ]);
    }
    expectSearches([
      [
        "PO/invoice from Quillon",
        { search: "Quillon", type: PO },
        { search: "Quillon", type: INVOICE },
      ],
      [
        "invoice+packing list for PO 4500123",
        { search: "PO 4500123", type: INVOICE },
        { search: "PO 4500123", type: LIST },
      ],
    ]);
  });

  it("are a list each, and no one paper of them is read", () => {
    expect(
      wantedIn("What is on the invoice 88020 and on PK-5512, page 2?")
        ?.searches,
    ).toEqual([
      { filters: { search: "88020", type: INVOICE }, then: "list" },
      { filters: { search: "PK-5512" }, then: "list" },
    ]);
  });

  it("are three at most, and what is more is named in the answer", () => {
    expectSearches([
      [
        "Find 88020, 88021, 88022 and 88023",
        { search: "88020" },
        { search: "88021" },
        { search: "88022" },
      ],
    ]);
    expectLeftOut([["Find 88020, 88021, 88022 and 88023", "88023"]]);
  });
});

describe("how it stands with one of two papers, and its date", () => {
  it("are its own, and not the other one's", () => {
    expectSearches([
      [
        "Confirmed POs and unconfirmed invoices",
        { type: PO, state: "confirmed" },
        { type: INVOICE, state: "needs_review" },
      ],
      [
        "Which POs are confirmed, and which invoices still need checking?",
        { type: PO, state: "confirmed" },
        { type: INVOICE, state: "needs_review" },
      ],
      [
        "Confirmed POs from Quillon and unconfirmed ones from Barrow",
        { search: "Quillon", type: PO, state: "confirmed" },
        { search: "Barrow", type: PO, state: "needs_review" },
      ],
      [
        "Invoices from Quillon in December and POs from Barrow in November",
        { search: "Quillon", type: INVOICE, ...DECEMBER },
        { search: "Barrow", type: PO, ...NOVEMBER },
      ],
      [
        "November POs and December invoices",
        { type: PO, ...NOVEMBER },
        { type: INVOICE, ...DECEMBER },
      ],
      [
        "the PO from November and the one from December",
        { type: PO, ...NOVEMBER },
        { type: PO, ...DECEMBER },
      ],
      [
        "confirmed POs from November and unconfirmed ones from December",
        { type: PO, state: "confirmed", ...NOVEMBER },
        { type: PO, state: "needs_review", ...DECEMBER },
      ],
      [
        "Show me my POs and the confirmed invoices",
        { type: PO },
        { type: INVOICE, state: "confirmed" },
      ],
      [
        "the confirmed POs and the invoices from Quillon",
        { search: "Quillon", type: PO, state: "confirmed" },
        { search: "Quillon", type: INVOICE },
      ],
      [
        "POs from Quillon in December and invoices from Barrow",
        { search: "Quillon", type: PO, ...DECEMBER },
        { search: "Barrow", type: INVOICE },
      ],
      [
        "the POs from Quillon and the unconfirmed ones from Barrow",
        { search: "Quillon", type: PO },
        { search: "Barrow", type: PO, state: "needs_review" },
      ],
    ]);
  });

  it("are said once for both where nothing parts them", () => {
    expectSearches([
      [
        "confirmed POs and invoices",
        { type: PO, state: "confirmed" },
        { type: INVOICE, state: "confirmed" },
      ],
      [
        "my POs and invoices that need checking",
        { type: PO, state: "needs_review" },
        { type: INVOICE, state: "needs_review" },
      ],
      [
        "the POs and the invoices from December",
        { type: PO, ...DECEMBER },
        { type: INVOICE, ...DECEMBER },
      ],
      [
        "POs from Quillon in December and invoices",
        { search: "Quillon", type: PO, ...DECEMBER },
        { search: "Quillon", type: INVOICE, ...DECEMBER },
      ],
      [
        "the invoice of 2 December and its packing list",
        {
          type: INVOICE,
          documentDateFrom: "2026-12-02",
          documentDateTo: "2026-12-02",
        },
        {
          type: LIST,
          documentDateFrom: "2026-12-02",
          documentDateTo: "2026-12-02",
        },
      ],
      [
        "unconfirmed invoices from Quillon and Barrow in December",
        {
          search: "Quillon",
          type: INVOICE,
          state: "needs_review",
          ...DECEMBER,
        },
        {
          search: "Barrow",
          type: INVOICE,
          state: "needs_review",
          ...DECEMBER,
        },
      ],
      [
        "the confirmed POs 4500123 and 4500124",
        { search: "4500123", type: PO, state: "confirmed" },
        { search: "4500124", type: PO, state: "confirmed" },
      ],
    ]);
  });

  it("narrow no paper that a number tells already", () => {
    expectSearches([
      [
        "the confirmed PO 4500123 and its packing list",
        { search: "PO 4500123", state: "confirmed" },
        { search: "PO 4500123", type: LIST },
      ],
      [
        "PO 4500123 and the invoices from Quillon in December",
        { search: "PO 4500123" },
        { search: "Quillon", type: INVOICE, ...DECEMBER },
      ],
      [
        "the invoice of 18 December and PO 4500123",
        {
          type: INVOICE,
          documentDateFrom: "2026-12-18",
          documentDateTo: "2026-12-18",
        },
        { search: "PO 4500123" },
      ],
    ]);
  });
});

describe("a number with a kind straight before it", () => {
  it("is a paper of that kind, whatever is asked of it", () => {
    expectSearches([
      [
        "Which PO is the invoice 88020 for?",
        { search: "88020", type: INVOICE },
      ],
      [
        "Which packing list belongs to invoice no. 88020?",
        { search: "88020", type: INVOICE },
      ],
      [
        "Which invoice belongs to PO 4500123?",
        { search: "PO 4500123", type: INVOICE },
      ],
    ]);
    // The row names the PO of an invoice, and no packing list.
    expectLeftOut([
      ["Which PO is the invoice 88020 for?"],
      ["Which packing list belongs to invoice no. 88020?", "packing list"],
    ]);
  });

  it("is on no other paper, so none is said to be missing for it", () => {
    const invoice = { search: "88020", type: INVOICE } as const;
    expectSearches([
      ["Show me invoice 88020 and its PO", invoice],
      ["the PO and the invoice 88020", invoice],
      ["invoice 88020, the packing list and the PO", invoice],
      ["my POs and the invoice 88020", { type: PO }, invoice],
      ["my last PO and the invoice 88020", { type: PO }, invoice],
      [
        "the file scan-0412.pdf and its packing list",
        { search: "scan-0412.pdf" },
      ],
      // A part stands on every paper, and so does the number of an order.
      [
        "the PO and the invoice with HX-MK-750B",
        { search: "HX-MK-750B", type: PO },
        { search: "HX-MK-750B", type: INVOICE },
      ],
      [
        "the invoice SO-0051 and its packing list",
        { search: "SO-0051", type: INVOICE },
        { search: "SO-0051", type: LIST },
      ],
    ]);
    expectLeftOut([
      ["Show me invoice 88020 and its PO"],
      ["invoice 88020, the packing list and the PO", "packing list"],
      ["the file scan-0412.pdf and its packing list", "packing list"],
    ]);
  });

  it("may be on another paper when nothing says whose it is, and then the answer says what was searched", () => {
    const question = "PK-5512, and the invoice that goes with it";
    expect(wantedIn(question)).toEqual({
      searches: [
        { filters: { search: "PK-5512" }, then: "list" },
        {
          filters: { search: "PK-5512", type: INVOICE },
          then: "list",
          guessed: true,
        },
      ],
      time: "none",
      leftOut: [],
    });
  });
});

describe("several sentences", () => {
  it("are searched for each, and what asks for no paper is passed over", () => {
    expectSearches([
      [
        "Hi Spark. I am looking for something. Find PK-5512. Or PK-5513.",
        { search: "PK-5512" },
        { search: "PK-5513" },
      ],
      [
        "A customer called.\nCan you find the invoice from Quillon?",
        { search: "Quillon", type: INVOICE },
      ],
    ]);
    expectNone(["Hello", "", "Thanks, that is the one I was looking for"]);
  });

  it("are one wish when the second only narrows the first", () => {
    expectSearches([
      [
        "Show me my POs. Only those from Quillon.",
        { search: "Quillon", type: PO },
      ],
    ]);
    expect(askedIn("My documents, but only the invoices")?.filters).toEqual({
      type: INVOICE,
    });
  });
});
