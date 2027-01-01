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
      ["invoices from Quillon under 2000 USD", "under 2000 USD"],
      ["invoices over 5000 USD from Quillon", "over 5000 USD"],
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

  it("is none of what people write around a question, here and in other places", () => {
    expectLeftOut([
      ["Dear team, kindly share the packing list for PO 4500123"],
      ["From Quillon I need the packing list"],
      ["either the PO or the invoice from Quillon"],
      ["Good morning, please show me the invoices from Quillon"],
      ["Re PO 4500123, where is the packing list?"],
      ["Same question for PO 4500124"],
      ["can find the invoice from Quillon lah"],
      ["invoice 88020 pls tq"],
      ["Is the invoice 88020 there, yeah?"],
      ["pretty sure the invoice 88020 was here"],
      ["No idea where the invoice 88020 is, can you help?"],
      ["no i mean the invoice from Quillon"],
      ["PO 4500123 or 4500124, not sure which"],
      ["PO 4500123, no idea which month"],
      ["Isn't PO 4500123 here?"],
      ["Isn't the PO from Quillon there?"],
      ["Where did PO 4500123 go?"],
      ["What happened to PO 4500123?"],
      ["order number 4500123"],
      ["the packing list for the order number SO-0051"],
      ["Quillon asked for their invoice"],
      ["Quillon is still chasing us for their invoice"],
    ]);
    expectSearches([
      [
        "Quillon is still chasing us for their invoice",
        { search: "Quillon", type: "SALES_INVOICE" },
      ],
    ]);
  });

  it("is as well what stands before the papers, when it is asked for too", () => {
    expectLeftOut([
      ["Show me the contract and the invoices from Quillon", "contract"],
      ["Give me the contract, the PO and the invoice 88020", "contract"],
      ["the contract and the packing list for PO 4500123", "contract"],
      ["Show me the warranty for the invoice 88020", "warranty"],
      ["I'm looking for the contract of the packing list PK-5512", "contract"],
      ["Is there a signed copy of the invoice 88020?", "signed"],
      ["Which contract belongs to the invoice 88020?", "contract"],
      ["Any news on the PO from Quillon?", "news"],
    ]);
    // These say who asks, how, and what happened.
    expectLeftOut([
      ["Priya is asking for the invoices from Quillon"],
      ["My colleague from the head office needs the invoices from Quillon"],
      ["Could you check if the PO from Quillon is there?"],
      ["I want to compare the invoices from Quillon"],
      ["We lost the invoice 88020, can you find it?"],
      ["I have misplaced the packing list for PO 4500123"],
    ]);
  });

  it("is whose papers are meant, when nobody was named", () => {
    expectLeftOut([
      ["Show me their invoices from December", "their"],
      ["Show me their invoices for PO 4500123"],
      // Here the papers before it are meant.
      ["Show me the confirmed POs and their invoices"],
    ]);
    // A list of everybody's would be a wrong one.
    expectNone([
      "Show me their invoices",
      "selvaran and hamriva both emailed me, need their invocies. thanks",
    ]);
  });

  it("is what is said of the newest paper, which is read as it is found", () => {
    expectLeftOut([
      ["the last invoice from Quillon that is signed", "signed"],
      // What is asked of the paper is no condition.
      ["What is the total on the last invoice from Quillon?"],
    ]);
  });

  it("is what the next sentence says of the ones that are meant", () => {
    expectLeftOut([
      [
        "Show me the POs from Quillon. I only want the overdue ones.",
        "overdue",
      ],
      ["Show me the POs from Quillon. The ones that are signed.", "signed"],
      ["Show me the POs from Quillon. Signed ones only.", "Signed"],
      ["Show me the POs from Quillon. They have to be signed.", "signed"],
      ["Show me the PO 4500123. I need it signed.", "signed"],
      [
        "Show me the PO 4500123, we want it properly stamped",
        "properly stamped",
      ],
      // When, and what for, is none of it.
      ["Show me the PO 4500123. I need it today."],
      ["Show me the PO 4500123. I need it for the meeting."],
    ]);
    expectSearches([
      [
        "Show me the POs from Quillon. I need the confirmed ones.",
        { search: "Quillon", type: "CUSTOMER_PO", state: "confirmed" },
      ],
      [
        "Show me the POs from Quillon. Those of December, please.",
        {
          search: "Quillon",
          type: "CUSTOMER_PO",
          documentDateFrom: "2026-12-01",
          documentDateTo: "2026-12-31",
        },
      ],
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
