import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectLeftOut,
  expectNone,
  expectSearches,
  wantedIn,
} from "../testing/spark-asked.contract.js";

// Each reader has its own tests beside it. These hold what becomes of a search.

const INVOICE = "SALES_INVOICE";
const LIST = "PACKING_LIST";
const DECEMBER = {
  documentDateFrom: "2026-12-01",
  documentDateTo: "2026-12-31",
} as const;

describe("what becomes of what is found", () => {
  it("is a list, when papers are asked for", () => {
    for (const question of [
      "Show me my uploads",
      "What have I uploaded?",
      "Find the invoice from Quillon",
      "my latest uploads",
      "PO 4500123",
      "Show me the customer POs in November",
      "the vendor's invoices in my uploads",
      "documents with part number HX-MK-750B",
      // What narrows them chooses one, and not the day it came in.
      "find the Quillon PO I just uploaded",
      "Show me the confirmed invoice that I uploaded",
      // Here "last" belongs to the month.
      "Find last December's invoice from Quillon",
      "What is the latest news on the invoice from Quillon?",
    ]) {
      expect(askedIn(question)?.then, question).toBe("list");
    }
    // And here to the POs, so the invoice is not the last one.
    expect(wantedIn("Find the last POs and the invoice")?.searches).toEqual([
      { filters: { type: "CUSTOMER_PO" }, then: "list" },
      { filters: { type: INVOICE }, then: "list" },
    ]);
  });

  it("is read when the newest one is meant, whatever else narrows it", () => {
    for (const [question, filters] of [
      ["What is in my latest upload?", {}],
      ["What does the document I uploaded say?", {}],
      [
        "Read the last invoice from Quillon",
        { search: "Quillon", type: INVOICE },
      ],
      // The words of a name do not stand between.
      [
        "the latest Quillon Trading invoice",
        { search: "Quillon Trading", type: INVOICE },
      ],
      [
        "find my last Barrow & Sons Trading waybill",
        { search: "Barrow & Sons Trading", type: "AWB" },
      ],
    ] as const) {
      expect(askedIn(question), question).toMatchObject({
        filters,
        then: "read-newest",
      });
    }
  });

  it("is offered when the newest one is to be opened", () => {
    for (const [question, filters] of [
      ["Open my latest upload", {}],
      ["Open the latest upload", {}],
      ["Open the last packing list", { type: LIST }],
      [
        "please open the last invoice from Quillon",
        { search: "Quillon", type: INVOICE },
      ],
    ] as const) {
      expect(askedIn(question), question).toMatchObject({
        filters,
        then: "offer-newest",
      });
    }
  });

  it("is read when what stands on it is asked, if there is only one", () => {
    for (const question of [
      "What does the packing list for PO 4500123 say?",
      "What is on PK-5512?",
      "Read the invoice from Quillon",
      "Summarise PK-5512",
      "What is the total on the invoice from Quillon?",
    ]) {
      expect(askedIn(question)?.then, question).toBe("read-only-one");
    }
  });

  it("has the page that was named", () => {
    for (const question of [
      "Show me page 2 of PK-5512",
      "Show me page 2, PK-5512",
    ]) {
      expect(askedIn(question), question).toMatchObject({
        filters: { search: "PK-5512" },
        then: "read-only-one",
        page: 2,
      });
    }
    expect(askedIn("my newest packing list page 2")).toMatchObject({
      filters: { type: LIST },
      then: "read-newest",
      page: 2,
    });
    expect(askedIn("Show me PK-5512")).not.toHaveProperty("page");
  });
});

describe("what is said in more than one step", () => {
  const ofQuillon = { search: "Quillon", type: INVOICE } as const;

  it("is the same wish, whatever somebody writes before and after it", () => {
    const WISH = "I need the invoice from Quillon";
    const ASKED = "where is the invoice from Quillon?";
    for (const question of [
      `Quick question: ${ASKED}`,
      `Sorry, one more question - ${ASKED}`,
      `Hmm, ${ASKED}`,
      `Well, ${ASKED}`,
      `By the way, ${ASKED}`,
      `FYI ${ASKED}`,
      `@Spark ${ASKED}`,
      `Excuse me, ${ASKED}`,
      `Afternoon, ${ASKED}`,
      `1) ${ASKED}`,
      `- ${ASKED}`,
      `For the audit: ${ASKED}`,
      "For the audit, can you find the invoice from Quillon?",
      `Ok great, ${WISH}`,
      `Oh and ${ASKED}`,
      `The customer called again, ${ASKED}`,
      `No. ${WISH}`,
      `Wrong one. ${WISH}`,
      `That is the wrong one, ${WISH}`,
      "Next: invoice from Quillon",
      `${WISH}. Nothing else.`,
      `${WISH}. Sorry for the trouble.`,
      `${WISH}. Working on the audit.`,
      `${WISH}. Hurry.`,
      `${WISH}. Correct?`,
      `${WISH}. Ta`,
      `${WISH}. Regards, Priya`,
      `${WISH}.\n\nBest regards,\nPriya Nair`,
      `${WISH}.\nThanks and regards\nPriya`,
      `${WISH}. Thanks, Priya`,
    ]) {
      expect(wantedIn(question), question).toEqual({
        searches: [{ filters: ofQuillon, then: "list" }],
        time: "none",
        leftOut: [],
      });
    }
  });

  it("has a second company all the same, where the next sentence names one", () => {
    const ofBarrow = { search: "Barrow", type: INVOICE } as const;
    expectSearches([
      ["Show me the invoices from Quillon. Barrow?", ofQuillon, ofBarrow],
      ["Show me the invoices from Quillon. Barrow too.", ofQuillon, ofBarrow],
      [
        "Show me the invoices from Quillon. Barrow Trading's as well.",
        ofQuillon,
        { search: "Barrow Trading", type: INVOICE },
      ],
      ["Show me the invoices.\nQuillon", ofQuillon],
      ["Invoices for:\nQuillon\nBarrow", ofQuillon, ofBarrow],
    ]);
    // Who asks for it may be a colleague as well, so that is only named.
    for (const question of [
      "Do we have the invoice? Quillon is asking for it.",
      "Do we have the invoice? Quillon needs it.",
    ]) {
      expectSearches([[question, { type: INVOICE }]]);
      expectLeftOut([[question, "Quillon"]]);
    }
    expectLeftOut([
      ["Do we have the invoice from Quillon? Priya needs it."],
      ["Do we have the invoice? The customer is asking for it."],
    ]);
    // With something wrong with the paper itself, the guide has the answer.
    expectNone([
      "I uploaded the wrong one, where is the invoice from Quillon?",
    ]);
  });

  it("is one wish, when the next sentence says more of the same papers", () => {
    expectSearches([
      [
        "Looking for a packing list. Should be from Barrow & Sons, sometime in December.",
        { search: "Barrow & Sons", type: LIST, ...DECEMBER },
      ],
      [
        "Hey. There is one doc I cannot find anywhere. Its a bill of lading for Zintara Infosys, dated 18 Nov.",
        {
          search: "Zintara Infosys",
          type: "BILL_OF_LADING",
          documentDateFrom: "2026-11-18",
          documentDateTo: "2026-11-18",
        },
      ],
      [
        "Show me the invoices from Quillon. December only, please.",
        { ...ofQuillon, ...DECEMBER },
      ],
      [
        "Show me the invoices from Quillon. And from Barrow.",
        ofQuillon,
        { search: "Barrow", type: INVOICE },
      ],
      [
        "I need the packing list. It is for PK-5512.",
        { search: "PK-5512", type: LIST },
      ],
      ["Quillon called. Can you find their invoice?", ofQuillon],
      ["Quillon called. Do we have an invoice from them?", ofQuillon],
      // What the first one tells is a story, and nothing that was asked.
      ["Quillon is on the phone. Show me their invoices.", ofQuillon],
      ["Find the invoice. Customer: Quillon", ofQuillon],
      // "The packing list" is that of the PO before it, and "my packing lists" are all of them.
      [
        "Show me PO 4500123. Do we have the packing list?",
        { search: "PO 4500123", type: LIST },
      ],
      [
        "Show me the invoices from Quillon. What about the packing lists?",
        ofQuillon,
        { search: "Quillon", type: LIST },
      ],
      [
        "Show me PO 4500123. Show me my packing lists.",
        { search: "PO 4500123" },
        { type: LIST },
      ],
      [
        "Show me the invoices from Quillon. How about December?",
        { ...ofQuillon, ...DECEMBER },
      ],
      [
        "First the invoice 88020. Then the packing list PK-5512.",
        { search: "88020", type: INVOICE },
        { search: "PK-5512", type: LIST },
      ],
      [
        "Is there a packing list for PO 4500123? If not, the invoice.",
        { search: "PO 4500123", type: LIST },
        { search: "PO 4500123", type: INVOICE },
      ],
    ]);
    expectLeftOut([
      ["Quillon is on the phone. Show me their invoices."],
      ["Looking for a signed packing list. It is from Quillon.", "signed"],
    ]);
  });

  it("says what the next sentence asks of them, and names what no search can tell", () => {
    const invoice = { search: "88020", type: INVOICE } as const;
    for (const [next, then, ...leftOut] of [
      ["What is the total?", "read-only-one"],
      ["Is it confirmed?", "read-only-one"],
      ["Where is it?", "list"],
      ["Is it paid?", "list", "paid"],
      ["When is it due?", "list", "due"],
    ] as const) {
      const question = `Show me invoice 88020. ${next}`;
      expect(wantedIn(question), question).toEqual({
        searches: [{ filters: invoice, then }],
        time: "none",
        leftOut,
      });
    }
    expectLeftOut([
      ["Show me the invoices from Quillon. Which ones are overdue?", "overdue"],
      ["Find PO 4500123, then open it"],
    ]);
  });

  it("is left to the guide, when the first one tells of somebody and no search would name them", () => {
    expectNone([
      "Quillon says the packing list is missing. Do we have it?",
      "Quillon called about an invoice. Do we have it?",
      "Show me the invoices from them",
    ]);
    expectLeftOut([["Show me the confirmed invoices from them", "from them"]]);
  });

  it("stays as it was, when the next one says nothing that can be searched by", () => {
    for (const talk of [
      "It is urgent.",
      "The customer is waiting.",
      "We met them in November.",
      "Barrow is not my customer.",
      "No one knows where they are.",
      "Thanks a lot!",
    ]) {
      const question = `Show me the invoices from Quillon. ${talk}`;
      expectSearches([[question, ofQuillon]]);
      expectLeftOut([[question]]);
    }
  });

  it("keeps the company, the numbers and the dates that stand before 'but only'", () => {
    expectSearches([
      ["papers for Quillon, but only the invoices", ofQuillon],
      [
        "papers for 4500123 and 4500871, but just the packing lists",
        { search: "4500123", type: LIST },
        { search: "4500871", type: LIST },
      ],
      [
        "the documents of December, but only the confirmed invoices",
        { type: INVOICE, state: "confirmed", ...DECEMBER },
      ],
      ["my documents, but only the invoices", { type: INVOICE }],
    ]);
  });
});
