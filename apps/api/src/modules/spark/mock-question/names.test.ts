import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectLeftOut,
  expectNone,
  expectSearches,
} from "../testing/spark-asked.contract.js";

const INVOICE = "SALES_INVOICE";
const LIST = "PACKING_LIST";
const PO = "CUSTOMER_PO";

/** Whether what each question is searched by was only taken for a company. */
function expectGuessed(guessed: boolean, questions: readonly string[]): void {
  for (const question of questions) {
    expect(askedIn(question)?.filters.search, question).toBeDefined();
    expect(askedIn(question)?.guessed ?? false, question).toBe(guessed);
  }
}

describe("the company", () => {
  it("stands after from, for, of or by, in capitals or not", () => {
    expectSearches([
      [
        "Which invoices came from Quillon Trading Pte Ltd?",
        { search: "Quillon Trading Pte Ltd", type: INVOICE },
      ],
      [
        "invoices from Selvaran Trading (Pvt) Ltd in my uploads",
        { search: "Selvaran Trading Pvt Ltd", type: INVOICE },
      ],
      ["any documents from quillon", { search: "quillon" }],
      ["documents from our vendor Halvorn", { search: "Halvorn" }],
      [
        "documents from accounts@halvorn.example",
        { search: "accounts@halvorn.example" },
      ],
      [
        "documents from Halvorn waiting for review",
        { search: "Halvorn", state: "needs_review" },
      ],
      [
        "Show the POs of Barrow & Sons, please",
        { search: "Barrow & Sons", type: PO },
      ],
      [
        "invoices from Barrow and Sons",
        { search: "Barrow and Sons", type: INVOICE },
      ],
    ]);
  });

  it("ends at a comma, and before a word that goes on with something else", () => {
    const ofQuillon = { search: "Quillon", type: INVOICE } as const;
    expectSearches([
      ["Find the invoices from Quillon, Priya asked for them", ofQuillon],
      ["the invoices from Quillon about Halvorn", ofQuillon],
      ["the invoices from Quillon, Dhaka", ofQuillon],
      // No company in the lists has a longer name, and a whole sentence is none.
      [
        "the invoices from Aldor Brenn Corvale Dunmar Estrel Fenwik Gald",
        { search: "Aldor Brenn Corvale Dunmar Estrel Fenwik", type: INVOICE },
      ],
    ]);
    // No paper is from both, so the other one is named in the answer.
    expectLeftOut([
      ["Find the invoices from Quillon, Priya asked for them"],
      ["the invoices from Quillon about Halvorn", "Halvorn"],
      ["the invoices from Quillon, Dhaka", "Dhaka"],
      [
        "the invoices from Aldor Brenn Corvale Dunmar Estrel Fenwik Gald",
        "Gald",
      ],
    ]);
  });

  it("may be said after what it is to us, with a comma or without one", () => {
    expectSearches([
      [
        "the PO from the customer, Quillon Trading",
        { search: "Quillon Trading", type: PO },
      ],
      [
        "The invoice I was looking for, Halvorn's",
        { search: "Halvorn", type: INVOICE },
      ],
    ]);
  });

  it("stands after another word only when it is written with a capital", () => {
    expectSearches([
      ["my documents with Quillon on them", { search: "Quillon" }],
      ["Which of my documents mention Halvorn?", { search: "Halvorn" }],
    ]);
    // Prices are no company, and no search can find them.
    expectNone(["my documents with prices"]);
  });

  it("stands beside a number or a time as well, with no word between them", () => {
    const december = {
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
    };
    expectSearches([
      ["PO 4500123 Quillon", { search: "PO 4500123 Quillon" }],
      ["invoice 88020 Quillon", { search: "88020 Quillon", type: INVOICE }],
      ["the Quillon PO 4500123", { search: "PO 4500123 Quillon" }],
      [
        "invoices Dec 2026 Quillon",
        { search: "Quillon", type: INVOICE, ...december },
      ],
    ]);
    // Behind a number and a comma it may be anybody.
    expectLeftOut([["PO 4500123, Priya", "Priya"]]);
    expectSearches([
      ["All invoices, Quillon", { search: "Quillon", type: INVOICE }],
    ]);
  });

  it("is no part of a month", () => {
    const december = {
      type: INVOICE,
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
    } as const;
    for (const part of ["early", "mid", "late"]) {
      for (const question of [
        `invoices from ${part} December`,
        `invoices from ${part}-December`,
        `the invoices of ${part} December`,
      ]) {
        expectSearches([[question, december]]);
        expectLeftOut([[question, part]]);
      }
    }
  });

  it("is not who confirmed or uploaded a paper, for that is somebody of ours", () => {
    expectSearches([
      ["the POs confirmed by Priya", { type: PO, state: "confirmed" }],
      ["the POs sent by Quillon", { search: "Quillon", type: PO }],
      [
        "the POs from Quillon checked by Priya",
        { search: "Quillon", type: PO, state: "confirmed" },
      ],
    ]);
    expectLeftOut([
      ["the POs confirmed by Priya", "Priya"],
      ["the POs from Quillon uploaded by Priya", "Priya"],
    ]);
    // Only the person's own uploads can be looked through.
    expectNone(["Show me the documents that were uploaded by Priya"]);
  });

  it("stands before the kind, as an owner or not", () => {
    expectSearches([
      ["Quillon's packing list", { search: "Quillon", type: LIST }],
      [
        "Quillon Trading's packing lists",
        { search: "Quillon Trading", type: LIST },
      ],
      ["Send me Quillon's packing list", { search: "Quillon", type: LIST }],
      ["Show me Halvorn invoices", { search: "Halvorn", type: INVOICE }],
      ["quillon invoices", { search: "quillon", type: INVOICE }],
      ["find quillon invoices", { search: "quillon", type: INVOICE }],
      ["the quillon invoice", { search: "quillon", type: INVOICE }],
      [
        "do we have any quillon trading packing lists?",
        { search: "quillon trading", type: LIST },
      ],
      [
        "show me quillon trading's latest invoices",
        { search: "quillon trading", type: INVOICE },
      ],
      [
        "Did somebody reread quillon's invoices?",
        { search: "quillon", type: INVOICE },
      ],
      [
        "Find Quillon Trading's latest invoices",
        { search: "Quillon Trading", type: INVOICE },
      ],
      [
        "Show me the Barrow & Sons packing lists",
        { search: "Barrow & Sons", type: LIST },
      ],
    ]);
    expectNone(["Find Quillon and invoices"]);
  });

  it("does not begin with what somebody wants done, though both have a capital", () => {
    const ofQuillon = { search: "Quillon", type: LIST } as const;
    expectSearches([
      ["Check Quillon's packing list", ofQuillon],
      ["Check Quillon packing lists", ofQuillon],
      ["Share Quillon's packing list", ofQuillon],
      ["Review Quillon's packing list", ofQuillon],
      ["Describe Quillon's packing list", ofQuillon],
      ["Retrieve Quillon's packing list", ofQuillon],
      [
        "Please check quillon's packing list",
        { search: "quillon", type: LIST },
      ],
      ["check quillon packing lists", { search: "quillon", type: LIST }],
      // A word of many companies' names is none by itself.
      [
        "Print Solutions' packing lists",
        { search: "Print Solutions", type: LIST },
      ],
    ]);
    // What is to be done with a paper is for the guide, whoever's paper it is.
    expectNone([
      "Approve Quillon's PO",
      "Cancel Quillon's PO",
      "Print Quillon's packing list",
      "Chase Quillon's packing list",
      "Print quillon's packing list",
      "Amend Quillon's PO",
      "Reverse Quillon's invoice",
      "Turn Quillon's packing list into a PDF",
      "Upload Quillon's packing list",
      "Upload the packing list from Quillon",
    ]);
  });

  it("stands behind the kind with a capital, when it is said to have sent it, or alone", () => {
    expectSearches([
      [
        "the invoice Quillon Trading gave us",
        { search: "Quillon Trading", type: INVOICE },
      ],
      [
        "Show me the PO Barrow & Sons raised",
        { search: "Barrow & Sons", type: PO },
      ],
      ["Did Quillon send an invoice?", { search: "Quillon", type: INVOICE }],
      ["my invoices Quillon", { search: "Quillon", type: INVOICE }],
      [
        "invoices Quillon December",
        {
          search: "Quillon",
          type: INVOICE,
          documentDateFrom: "2026-12-01",
          documentDateTo: "2026-12-31",
        },
      ],
    ]);
  });

  it("stands behind what it is, when that begins a part of the sentence", () => {
    expectSearches([
      ["invoice, customer Quillon", { search: "Quillon", type: INVOICE }],
      [
        "my packing lists, vendor is Halvorn",
        { search: "Halvorn", type: LIST },
      ],
      // Here it is only the one who asks.
      [
        "our customer Quillon wants the invoice from Barrow",
        { search: "Barrow", type: INVOICE },
      ],
    ]);
  });

  it("owns the paper that it asks for again", () => {
    expectSearches([
      [
        "Quillon wants their invoice again",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "Barrow & Sons is asking about its last packing lists",
        { search: "Barrow & Sons", type: LIST },
      ],
    ]);
    expectNone(["Priya wants an invoice"]);
  });

  it("may hold a word that says something else where it stands alone", () => {
    expectSearches([
      [
        "invoices from Lumetta Digital",
        { search: "Lumetta Digital", type: INVOICE },
      ],
      ["anything from lumetta digital?", { search: "lumetta digital" }],
      ["digital invoices from Quillon", { search: "Quillon", type: INVOICE }],
    ]);
    expectLeftOut([["digital invoices from Quillon", "digital"]]);
  });

  it("stands after 'to' only behind a word of sending or relating, or the kind itself", () => {
    const ofQuillon = { search: "Quillon", type: INVOICE } as const;
    expectSearches([
      ["Which invoices were sent to Quillon?", ofQuillon],
      ["the invoice we issued to Quillon", ofQuillon],
      ["the invoices that relate to Quillon", ofQuillon],
      ["invoices to Quillon", ofQuillon],
    ]);
    expectNone([
      "Which invoices are posted to Business Central?",
      "What papers does a shipment to India need?",
    ]);
  });

  it("is not a word that only describes the papers, or that no verb of a search comes before", () => {
    expectNone([
      "find duplicate invoices",
      "Show me all the signed packing lists",
      "find the stamped PO",
      "which matching documents are there",
      "differences between documents",
      "Will this app save invoices?",
      "Which shipments are missing their AWB?",
      // Nobody of them has a name.
      "my documents from customers",
    ]);
  });

  it("is looked for beside a number, when it has a capital and is no reason to ask", () => {
    const ofThePo = { search: "PO 4500123", type: LIST } as const;
    expectSearches([
      [
        "the invoice for PO 4500123 from Quillon",
        { search: "PO 4500123 Quillon", type: INVOICE },
      ],
      // The number has said which one, so this is who wants it.
      ["the packing list for PO 4500123 for Priya", ofThePo],
      ["quillon packing list for PO 4500123", ofThePo],
    ]);
    expectLeftOut([
      ["the packing list for PO 4500123 for Priya", "Priya"],
      ["quillon packing list for PO 4500123", "quillon"],
    ]);
  });

  it("is the one whose place is surer, when two are named for one paper", () => {
    expectSearches([
      ["a PO from Quillon for Dubai", { search: "Quillon", type: PO }],
    ]);
    expectLeftOut([["a PO from Quillon for Dubai", "Dubai"]]);
  });

  it("is cut to what the search takes", () => {
    const long = `Aaa${"b".repeat(120)}`;
    expect(askedIn(`invoices from ${long}`)?.filters.search).toBe(
      long.slice(0, 100),
    );
  });
});

describe("a word that is only taken for a company", () => {
  it("is one in small letters, or a country, and the search says so", () => {
    expectGuessed(true, [
      "any documents from quillon",
      "quillon invoices",
      "show me quillon trading's latest invoices",
      "the PI halvorn sent us",
      "Which POs are for monitors?",
      "POs from India",
      "FIND THE QUILLON INVOICES",
    ]);
    expectGuessed(false, [
      "any documents from Quillon",
      "Quillon's invoices",
      "documents from our vendor Halvorn",
    ]);
  });

  it("stands straight behind from, for or of, and behind nothing that leads to a reason", () => {
    expectSearches([
      ["invoices of quillon", { search: "quillon", type: INVOICE }],
      ["invoices sent by quillon", { search: "quillon", type: INVOICE }],
      [
        "invoices from barrow and sons",
        { search: "barrow and sons", type: INVOICE },
      ],
      // An article, an owner or "by" alone lead to what somebody wants it for, or by when.
      ["my invoices for the auditors", { type: INVOICE }],
      ["my invoices for my report", { type: INVOICE }],
      ["my invoices by noon", { type: INVOICE }],
    ]);
  });

  it("gives way to a company with a capital, and is named in the answer", () => {
    expectSearches([
      ["Quillon invoices for laptops", { search: "Quillon", type: INVOICE }],
    ]);
    expectLeftOut([["Quillon invoices for laptops", "laptops"]]);
  });

  it("ends in small letters before what is said of its paper", () => {
    for (const [said, ...leftOut] of [
      ["due this month", "due this month"],
      ["ready for shipping", "ready for shipping"],
      ["unsigned", "unsigned"],
      ["totalling 5000 USD", "totalling 5000 USD"],
      ["worth 5000 USD", "worth 5000 USD"],
      ["held at customs", "held at customs"],
      ["etc."],
    ] as const) {
      const question = `the invoices from quillon ${said}`;
      expectSearches([[question, { search: "quillon", type: INVOICE }]]);
      expectLeftOut([[question, ...leftOut]]);
    }
    expectSearches([
      [
        "the invoices from quillon trading",
        { search: "quillon trading", type: INVOICE },
      ],
      ["invoices from barrow & co", { search: "barrow & co", type: INVOICE }],
    ]);
  });

  it("is not guessed where the words around it say more than it can explain", () => {
    expectSearches([
      ["invoices for laptops", { search: "laptops", type: INVOICE }],
    ]);
    expectNone([
      "the quillon invoice with keyboards",
      "invoices for laptops with keyboards",
      "awb for the sri lanka shipments",
    ]);
  });
});
