import type { DocumentSearch } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectNone,
  expectSearches,
} from "../testing/spark-asked.contract.js";

const INVOICE = "SALES_INVOICE";
const LIST = "PACKING_LIST";
const PO = "CUSTOMER_PO";

describe("the ways to ask", () => {
  it("are a question, a wish, a verb, or the papers themselves", () => {
    for (const question of [
      "Do we have packing lists from Quillon?",
      "got any packing lists from Quillon",
      "I need the packing lists from Quillon",
      "I need Quillon packing lists",
      "We're looking for the packing lists from Quillon",
      "I'd like to see the packing lists from Quillon",
      "May I see the packing lists from Quillon?",
      "May I have the packing lists from Quillon?",
      "Can you please find the packing lists from Quillon",
      "please email us the packing lists from Quillon",
      "forward me the packing lists from Quillon",
      "Could you print me the packing lists from Quillon?",
      "can help me find the packing lists from Quillon",
      "Do you still have the packing lists from Quillon?",
      "how many packing lists from Quillon do I have",
      "there should be packing lists from Quillon",
      "URGENT need the packing lists from Quillon",
      "kindly share the packing lists from Quillon",
      "There are packing lists from Quillon that I cannot find",
      "packing lists from Quillon",
      "only packing lists from Quillon",
      "all the latest packing lists from Quillon",
      "a list of the packing lists from Quillon",
      "the relevant packing lists from Quillon",
      "I uploaded the packing lists from Quillon, show them to me",
      "Let me see the packing lists from Quillon",
      "Let me have a look at the packing lists from Quillon",
      "Let's see the packing lists from Quillon",
      "View the packing lists from Quillon",
      "Retrieve the packing lists from Quillon",
      "Searching for the packing lists from Quillon",
      "Trying to find the packing lists from Quillon",
      "I have to check the packing lists from Quillon",
      "Send the packing lists from Quillon to me",
      "Pass me the packing lists from Quillon",
      "I think we have packing lists from Quillon",
      "We should have packing lists from Quillon",
      "one of the packing lists from Quillon",
      "Would you be able to find the packing lists from Quillon?",
      "Could you be so kind as to send me the packing lists from Quillon?",
      "Is it possible to see the packing lists from Quillon?",
      "I'd be grateful if you could find the packing lists from Quillon",
    ]) {
      expectSearches([[question, { search: "Quillon", type: LIST }]]);
    }
  });

  it("are none of these when somebody only speaks of papers", () => {
    expectNone([
      "I got the packing lists from Quillon",
      "We checked the packing lists from Quillon",
      "They want the packing lists from Quillon",
      "I asked Priya to find the packing lists from Quillon",
      "The customer sent the invoice twice",
      "The PO is already confirmed",
      "PO already confirmed",
      "The list of documents is empty",
      "Share the packing lists from Quillon with Barrow",
      "I have sent our purchase order to the supplier",
      "Let me know when the PO from Quillon comes in",
      "Let me upload the packing list from Quillon",
      "Trying to upload the packing list from Quillon",
      "We should have a PO for every order",
      "I think we have to sign the PO from Quillon",
    ]);
  });
});

describe("a question about one paper", () => {
  const DATED: DocumentSearch = {
    type: PO,
    documentDateFrom: "2026-12-18",
    documentDateTo: "2026-12-18",
  };

  it.each<[string, DocumentSearch]>([
    ["What is the total on my latest upload?", {}],
    ["Summarise my latest upload", {}],
    ["Does my last upload have a PO number?", {}],
    ["How many pages has the file I uploaded?", {}],
    ["What did the AI find in the last document?", {}],
    ["I'd like to see the newest upload", {}],
    ["the latest packing list", { type: LIST }],
    ["What does the last PO say about delivery?", { type: PO }],
    // What stands on it is no kind of its own.
    ["What is the PO number on my last invoice?", { type: INVOICE }],
    // What is asked of it does not choose it.
    ["What needs checking on my last upload?", {}],
    ["Is my last upload confirmed?", {}],
    [
      "What is the total of the invoice I uploaded yesterday?",
      { type: INVOICE },
    ],
    [
      "What is in my last confirmed invoice?",
      { type: INVOICE, state: "confirmed" },
    ],
    [
      "What is in my last unconfirmed invoice?",
      { type: INVOICE, state: "needs_review" },
    ],
  ])("reads the newest: %s", (question, filters) => {
    expect(askedIn(question)?.then).toBe("read-newest");
    expectSearches([[question, filters]]);
  });

  it.each<[string, DocumentSearch]>([
    ["What type is my upload?", {}],
    ["What is the status of my invoice?", { type: INVOICE }],
    ["What is the PO number of PK-5512?", { search: "PK-5512" }],
    ["What type is scan_0032.pdf?", { search: "scan_0032.pdf" }],
    ["What is the total on the PO of 18 December?", DATED],
    ["Summarise the PO of 18 December", DATED],
  ])("reads it if there is only one: %s", (question, filters) => {
    expect(askedIn(question)?.then).toBe("read-only-one");
    expectSearches([[question, filters]]);
  });

  // Spark read the newest upload for all of these before it could search.
  it("is understood in every way that it was before", () => {
    const one = [
      "my upload",
      "the latest upload",
      "my last document",
      "my most recent file",
      "the document I just uploaded",
      "the document I uploaded yesterday",
      "the file we uploaded this morning",
      "the last uploaded file",
    ];
    const ways = [
      "What is in it?",
      "What does it say?",
      "Show me it",
      "Read it",
      "Tell me about it",
      "Explain it",
      "Has it been read?",
      "What is the total on it?",
      "What fields are in it?",
      "Who is the customer on it?",
      "I want to know what is in it",
      "Could you summarise it?",
      "it",
    ];
    for (const paper of one) {
      for (const way of ways) {
        expectSearches([[way.replace(/\bit\b/, paper), {}]]);
      }
    }
  });

  it("is left to the guide when it asks how the app treats it", () => {
    expectNone([
      "Who can see my upload?",
      "What happens to my upload?",
      "What does the AI do with my document?",
      "What is my upload limit?",
      "What type of document should I upload?",
      "What does confirmed mean on my documents?",
      "What is on the documents page?",
      "Explain my upload page",
      "Explain the packing list",
      "I uploaded the invoice, but it read none of the fields",
    ]);
  });
});

describe("a question that asks for no paper", () => {
  it("is about the app, or a task that the guide has", () => {
    expectNone([
      "How do I upload a packing list?",
      "Can I upload invoices from Quillon?",
      "I need to print the packing list for PO 4500123",
      "I need to produce an invoice for PO 4500123",
      "Where do I have to send the invoice from Quillon?",
      "I want to upload the packing list for PO 4500123",
      "Upload PO 4500123",
      "please upload PK-5512",
      "Upload December invoices",
      "Upload Quillon packing lists",
      "Where do I upload an invoice?",
      "Where do I confirm a PO?",
      "Can I change the PO from Quillon?",
      "Should we send the invoice 88020 again?",
      "What happens after I confirm PO 4500123?",
      "Who can see the invoices from Quillon?",
      "Who approves the invoice from Quillon?",
      "Can POs be confirmed by Finance?",
      "May a confirmed invoice be deleted?",
      "Should uploaded packing lists be checked by two people?",
    ]);
    // "How many" is not how a thing is done.
    expectSearches([
      [
        "How many invoices do I have from Quillon?",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "Can the invoice 88020 be confirmed?",
        { search: "88020", type: INVOICE, state: "needs_review" },
      ],
    ]);
  });

  it("is about what Spark can do, or what somebody has to do", () => {
    expectNone([
      "Do you read scans?",
      "Are you able to read scans?",
      "Is it possible to confirm a PO from Quillon?",
      "Can you read my invoices?",
      "What can you do with my documents?",
      "Can Spark translate the invoice 88020?",
      "Can you approve the PO from Quillon?",
      "Do I need to check every document?",
      "must I check all my invoices again?",
      "Do we need an invoice for India?",
      "Translate the invoice 88020",
      "I need help with an invoice",
      "Can you help me with my invoices?",
    ]);
    // With the paper itself named, they ask for it as well.
    expectSearches([
      ["Can you check invoice 88020?", { search: "88020", type: INVOICE }],
      [
        "Do I need to check the PO from Quillon?",
        { search: "Quillon", type: PO },
      ],
      ["Do you have any invoices?", { type: INVOICE }],
      [
        "I need help with the invoice 88020",
        { search: "88020", type: INVOICE },
      ],
    ]);
  });

  it("is about sending one to somebody else", () => {
    expectNone([
      "Send the invoice to Quillon",
      "please send the invoice 88020 to Quillon",
      "Can you send the packing list to Quillon?",
      "Send Quillon's packing list to Barrow",
    ]);
    // What was sent, or is to come to the person, is looked for.
    expectSearches([
      [
        "Send me the invoice that we sent to Quillon",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "Can you send the invoice from Quillon to me?",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "Which invoices did we send to Quillon?",
        { search: "Quillon", type: INVOICE },
      ],
    ]);
  });

  it("is no upload to make where the word is the paper itself", () => {
    expectSearches([
      ["Upload from Quillon", { search: "Quillon" }],
      ["Upload for PO 4500123", { search: "PO 4500123" }],
    ]);
  });

  it("is what to do with papers, in two words", () => {
    expectNone([
      "create invoices",
      "Approve invoices",
      "translate invoices",
      "sort invoices",
      "explain proforma invoice",
      "monthly invoices",
    ]);
    // Any other word may be a company.
    expectSearches([
      ["quillon invoices", { search: "quillon", type: INVOICE }],
    ]);
  });

  it("is about an upload with which something is the matter", () => {
    expectNone([
      "I uploaded the wrong invoice from Quillon",
      "Why was my upload refused?",
      "My last document is stuck",
      "My upload failed",
      "the upload that failed",
      "There is a problem with PO 4500123",
      "Delete PK-5512",
    ]);
  });

  it("is about an order by its own number, or what its own record tells", () => {
    expectNone([
      "SO-0051",
      "Where is SO-0051?",
      "What is the total on the invoice of SO-0051?",
      "Has the invoice for SO-0051 been paid?",
      "Which customer is the packing list of SO-0051 for?",
    ]);
  });

  it("says what papers of any kind are for, and not which they are", () => {
    expectNone([
      "the papers for the auditors",
      "the documents for the audit in March",
    ]);
    expectSearches([
      ["the invoices for the auditors", { type: INVOICE }],
      ["my documents for the meeting", {}],
      ["I need the documents for the meeting", {}],
    ]);
  });

  it("names nothing that could be looked for", () => {
    expectNone([
      "What is a packing list?",
      "Is there a packing list?",
      "invoices",
      "Which of my uploads has this part number on it?",
      "Is the invoice from December confirmed by Finance?",
      "Which POs came in twice today?",
      // The search takes no single letter.
      "find the PO from B",
    ]);
  });
});
