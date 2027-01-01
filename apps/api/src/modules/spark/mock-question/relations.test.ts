import { describe, it } from "vitest";
import { expectLeftOut, expectNone } from "../testing/spark-asked.contract.js";

describe("the words that join a paper to what names it", () => {
  it("are passed over between the two", () => {
    expectLeftOut([
      ["the packing list that goes with PO 4500123"],
      ["the invoice matching PO 4500123"],
      ["invoices that are associated with PO 4500123"],
      ["my documents which relate to Quillon"],
      ["papers bearing the number PK-5512"],
      ["which documents quote PO 4500123"],
      ["is there a PO that covers HX-MK-750B"],
      ["the packing list that came along with PO 4500123"],
      ["documents with reference to PO 4500123"],
      ["the invoice with the reference PK-5512"],
      ["the packing list in connection with PO 4500123"],
      ["is there an invoice on record for PO 4500123"],
      ["the files we hold for Quillon"],
      ["the packing list I was sent for PO 4500123"],
      ["the invoice made out to Quillon"],
      ["a full list of the relevant invoices from Quillon"],
    ]);
  });

  it("are named anywhere else, and where they are a thing or say what one is like", () => {
    expectLeftOut([
      ["Show me the quotes and the invoices from Quillon", "quotes"],
      ["Show me the packing list and the quotes for PO 4500123", "quotes"],
      ["Show me the quote for PO 4500123", "quote"],
      ["Is there a cover for the invoice 88020?", "cover"],
      ["Is there an invoice with quotes for PO 4500123?", "quotes"],
      ["the invoice for the attached PO 4500123", "attached"],
      ["the attached invoice from Quillon", "attached"],
      [
        "the packing list attached to the email from Quillon",
        "attached to the email",
      ],
      ["the PO on hold from Quillon", "hold"],
      ["the complete invoices from Quillon", "complete"],
    ]);
    // No paper is named beside them, so the guide answers.
    expectNone([
      "What quotes have I got from Quillon?",
      "What covers did Quillon send?",
    ]);
  });
});
