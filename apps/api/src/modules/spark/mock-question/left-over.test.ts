import { describe, it } from "vitest";
import {
  expectLeftOut,
  expectNone,
  expectSearches,
} from "../testing/spark-asked.contract.js";

describe("what no search can follow", () => {
  it("is what is left over, as it was typed and in its order, whatever the words are", () => {
    expectLeftOut([
      ["Which invoices from Quillon are overdue?", "overdue"],
      ["the amended PO 4500123", "amended"],
      ["Overdue invoices from Quillon", "Overdue"],
      ["the biggest PO from Quillon", "biggest"],
      [
        "Find the Overdue and unsigned invoices from Quillon",
        "Overdue",
        "unsigned",
      ],
      [
        "the urgent invoice from Quillon signed by the manager",
        "urgent",
        "signed by the manager",
      ],
      ["the oldest invoice from Quillon", "oldest"],
      ["the packing list for PO 4500123 with 24 cartons", "24 cartons"],
      ["petalon packing list, the one w the keyboards", "keyboards"],
      ["the invoices from Quillon and print them", "print"],
      // A name that no rule knows is as much a word of the question.
      ["the PO 4500123 v2", "v2"],
    ]);
  });

  it("is none of the small words, of who asks, and of what only joins a paper to its name", () => {
    expectLeftOut([
      ["Could you please show me the last three invoices from Quillon again?"],
      ["Do you still have any documents which mention HX-MK-750B?"],
      ["My colleague would like to see the documents regarding PO 4500123"],
      ["the vendor's invoice for the Quillon order"],
      ["the documents that the customer sent us for PO 4500123"],
    ]);
  });

  it("is a party that only says whose kind of paper it is", () => {
    expectSearches([["vendor invoices", { type: "SALES_INVOICE" }]]);
    expectLeftOut([["vendor invoices", "vendor"]]);
    // With the company itself named, the word says no more than its name does.
    expectLeftOut([["the vendor invoices from Quillon"]]);
  });

  it("leaves the whole question to the guide when nothing else tells which papers are meant", () => {
    expectNone([
      "Which invoices are overdue?",
      "Show me my oldest document",
      "the biggest PO",
      "Which invoices are over 50,000 USD?",
      "my urgent POs",
      "proformas to pay next week",
      "invoices with new bank details",
    ]);
  });

  it("leaves it to the guide as well when it is more than a few words", () => {
    expectNone([
      "the red, green, blue and yellow invoice from Quillon",
      "the invoice from Quillon whose third line has wrong delivery terms written beside two damaged pallets",
    ]);
  });
});
