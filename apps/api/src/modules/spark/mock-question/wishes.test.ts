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
