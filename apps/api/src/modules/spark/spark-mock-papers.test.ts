import { describe, expect, it } from "vitest";
import { papersAskedOf, type PapersAsked } from "./spark-mock-papers.js";

const TODAY = "2027-01-01";
const asked = (question: string): PapersAsked | null =>
  papersAskedOf(question, TODAY);
const filtersOf = (question: string) => asked(question)?.filters;
const thenOf = (question: string) => asked(question)?.then;

type Filters = PapersAsked["filters"];
/** Each question, and the filters it has to come to. */
function expectFilters(table: readonly (readonly [string, Filters])[]): void {
  for (const [question, filters] of table) {
    expect(filtersOf(question), question).toEqual(filters);
  }
}

describe("a number that a question names", () => {
  it("is a PO number in every spelling, kept as it was typed", () => {
    expectFilters([
      ["Find PO-4500123", { search: "PO-4500123" }],
      ["Find PO 4500123", { search: "PO 4500123" }],
      ["Find P.O. 4500123", { search: "PO 4500123" }],
      ["Find P.O.4500123", { search: "P.O.4500123" }],
      ["Find po4500123", { search: "po4500123" }],
      ["Find PO#4500123", { search: "PO#4500123" }],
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
    expectFilters([
      [
        "Is there a packing list for PO 4500 123 yet?",
        { search: "PO 4500 123", type: "PACKING_LIST" },
      ],
      ["Find PO 4500123, 4500124", { search: "PO 4500123" }],
      [
        "Find PO 4500123 14 December 2026",
        {
          search: "PO 4500123",
          documentDateFrom: "2026-12-14",
          documentDateTo: "2026-12-14",
        },
      ],
      [
        "Find the PO 18 December 2026",
        {
          type: "CUSTOMER_PO",
          documentDateFrom: "2026-12-18",
          documentDateTo: "2026-12-18",
        },
      ],
    ]);
  });

  it("alone is looked for in every kind of paper, and with a kind in that one", () => {
    expectFilters([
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
    expectFilters([
      [
        "Which invoices have 8802314?",
        { search: "8802314", type: "SALES_INVOICE" },
      ],
      [
        "Show the packing list PK-5512",
        { search: "PK-5512", type: "PACKING_LIST" },
      ],
      ["Any documents with HX-MK-750B on them?", { search: "HX-MK-750B" }],
      [
        "Which invoices have part number HX MK 750B?",
        { search: "HX MK 750B", type: "SALES_INVOICE" },
      ],
      [
        "Which invoices have part HX MK 750B?",
        { search: "HX MK 750B", type: "SALES_INVOICE" },
      ],
      [
        "Which part is on invoice 88020?",
        { search: "88020", type: "SALES_INVOICE" },
      ],
      ["purchase orders 4500123", { search: "4500123", type: "CUSTOMER_PO" }],
      ["the documents for order SO-0051", { search: "SO-0051" }],
      ["Find scan_0032.pdf", { search: "scan_0032.pdf" }],
    ]);
    // Letters alone are no part that a search can tell from a word, and a date beside them is none of it.
    for (const question of [
      "Which invoices have part HX?",
      "Find the invoices for part HX December 2026",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });

  it("asks for a paper without its kind only when nothing more is said of it", () => {
    expectFilters([
      ["Find PK-5512", { search: "PK-5512" }],
      ["HX-MK-750B", { search: "HX-MK-750B" }],
      ["PK-5512 from Quillon", { search: "PK-5512 Quillon" }],
      [
        "Find PK-5512 from Quillon Trading",
        { search: "PK-5512 Quillon Trading" },
      ],
    ]);
    for (const question of [
      "What is 2FA?",
      "What does error 404 mean?",
      "What is the stock of HX-MK-750B?",
      "How many HX-MK-750B do we have?",
      "Do we have HX-MK-750B?",
      "Is PK-5512 from Quillon overdue?",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });

  it("is no count, no amount, no page and no year", () => {
    expectFilters([
      ["Show me my last 3 invoices", { type: "SALES_INVOICE" }],
      [
        "Which invoices from Quillon are over 5000 USD?",
        { search: "Quillon", type: "SALES_INVOICE" },
      ],
      ["What is on page 2 of PK-5512?", { search: "PK-5512" }],
    ]);
    for (const question of [
      "Which invoices from Quillon are over 5000?",
      "Invoices from Quillon, 5000 dollars",
      "Invoices from Quillon with a 24-inch monitor",
      "Show me the 120 invoices from Quillon",
      "Invoices of 5000 USD from Quillon",
      "Find the invoice for 1500 units from Quillon",
    ]) {
      expect(filtersOf(question), question).toEqual({
        search: "Quillon",
        type: "SALES_INVOICE",
      });
    }
    expect(asked("Find invoice 2025")).toBeNull();
  });

  it("is the first of two that are joined, because every word of a search has to fit one paper", () => {
    expectFilters([
      ["Find PO-4500123 and PO-4500124", { search: "PO-4500123" }],
      ["Find PK-5512, PK-5513", { search: "PK-5512" }],
      ["Find PK-5512 or PK-5513", { search: "PK-5512" }],
      // Two numbers of one paper are both looked for.
      [
        "the invoice for PO 4500123 with HX-MK-750B",
        { search: "PO 4500123 HX-MK-750B", type: "SALES_INVOICE" },
      ],
      [
        "PO 4500123 and its packing list PK-5512",
        { search: "PO 4500123 PK-5512", type: "PACKING_LIST" },
      ],
    ]);
  });
});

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
        ["PL", "PLs", "packing list", "packing lists", "packing slips"],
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
        expect(filtersOf(`Show me my ${name}`), name).toEqual({ type });
      }
    }
  });

  it("is any kind, where only papers are spoken of", () => {
    const words = "document upload file paper scan PDF".split(" ");
    for (const name of words.flatMap((word) => [word, `${word}s`])) {
      expect(filtersOf(`Show me my ${name}`), name).toEqual({});
    }
    for (const word of words) {
      expect(filtersOf(`Find ${word}s of type packing list`), word).toEqual({
        type: "PACKING_LIST",
      });
    }
    expect(filtersOf("What have we uploaded?")).toEqual({});
    expect(asked("Can we see what Priya uploaded?")).toBeNull();
  });

  it("may stand after the word type or kind, as the filters of the page are called", () => {
    for (const question of [
      "find documents of type packing list",
      "find documents by type packing list",
      "Find documents, type: packing list",
      "Show me uploads of the kind packing list",
    ]) {
      expect(asked(question), question).toMatchObject({
        filters: { type: "PACKING_LIST" },
        then: "list",
      });
    }
    expect(asked("documents of type packing list in December")).toMatchObject({
      filters: { type: "PACKING_LIST", documentDateFrom: "2026-12-01" },
      then: "list",
    });
  });

  it("is the first one named, and none when two are asked for together", () => {
    expectFilters([
      [
        "the packing list for the PO from Quillon",
        { search: "Quillon", type: "PACKING_LIST" },
      ],
      ["the PO and the invoice from Quillon", { search: "Quillon" }],
      ["my invoices and packing lists", {}],
      [
        "the invoice and the invoices from Quillon",
        { search: "Quillon", type: "SALES_INVOICE" },
      ],
    ]);
  });
});

describe("the company", () => {
  it("stands after from, for, of or by, in capitals or not", () => {
    expectFilters([
      [
        "Which invoices came from Quillon Trading Pte Ltd?",
        { search: "Quillon Trading Pte Ltd", type: "SALES_INVOICE" },
      ],
      [
        "invoices from Selvaran Trading (Pvt) Ltd in my uploads",
        { search: "Selvaran Trading Pvt Ltd", type: "SALES_INVOICE" },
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
        { search: "Barrow & Sons", type: "CUSTOMER_PO" },
      ],
    ]);
  });

  it("ends at a comma, and before a word that goes on with something else", () => {
    const filters = { search: "Quillon", type: "SALES_INVOICE" } as const;
    for (const question of [
      "Find the invoices from Quillon, Priya asked for them",
      "the invoices from Quillon about Halvorn",
      "the invoices from Quillon and print them",
    ]) {
      expect(filtersOf(question), question).toEqual(filters);
    }
    expect(filtersOf("the invoices from Quillon and PO 4500123")).toEqual({
      ...filters,
      search: "PO 4500123 Quillon",
    });
    // No company in the lists has a longer name, and a whole sentence is none.
    expect(
      filtersOf(
        "the invoices from Aldor Brenn Corvale Dunmar Estrel Fenwik Gald",
      ),
    ).toEqual({
      ...filters,
      search: "Aldor Brenn Corvale Dunmar Estrel Fenwik",
    });
  });

  it("may be said after what it is to us, with a comma or without one", () => {
    expectFilters([
      [
        "the PO from the customer, Quillon Trading",
        { search: "Quillon Trading", type: "CUSTOMER_PO" },
      ],
      [
        "The invoice I was looking for, Halvorn's",
        { search: "Halvorn", type: "SALES_INVOICE" },
      ],
    ]);
  });

  it("stands after another word only when it is written with a capital", () => {
    expectFilters([
      ["my documents with Quillon on them", { search: "Quillon" }],
      ["Which of my documents mention Halvorn?", { search: "Halvorn" }],
    ]);
    // Prices are no company, and no search can find them.
    expect(asked("my documents with prices")).toBeNull();
  });

  it("stands before the kind, as an owner or not", () => {
    expectFilters([
      ["Quillon's packing list", { search: "Quillon", type: "PACKING_LIST" }],
      [
        "Quillon Trading's packing lists",
        { search: "Quillon Trading", type: "PACKING_LIST" },
      ],
      [
        "Send me Quillon's packing list",
        { search: "Quillon", type: "PACKING_LIST" },
      ],
      [
        "Show me Halvorn invoices",
        { search: "Halvorn", type: "SALES_INVOICE" },
      ],
      ["quillon invoices", { search: "quillon", type: "SALES_INVOICE" }],
      ["find quillon invoices", { search: "quillon", type: "SALES_INVOICE" }],
      [
        "do we have any quillon trading packing lists?",
        { search: "quillon trading", type: "PACKING_LIST" },
      ],
      [
        "show me quillon trading's latest invoices",
        { search: "quillon trading", type: "SALES_INVOICE" },
      ],
      [
        "Did somebody reread quillon's invoices?",
        { search: "quillon", type: "SALES_INVOICE" },
      ],
      [
        "Find Quillon Trading's latest invoices",
        { search: "Quillon Trading", type: "SALES_INVOICE" },
      ],
      [
        "Show me the Barrow & Sons packing lists",
        { search: "Barrow & Sons", type: "PACKING_LIST" },
      ],
    ]);
    // "And" joins two kinds here, and no name.
    expect(
      filtersOf("Show me my invoices and Quillon's packing lists")?.search,
    ).toBe("Quillon");
    expect(asked("Find Quillon and invoices")).toBeNull();
  });

  it("stands behind the kind with a capital, when it is said to have sent it, or alone", () => {
    expectFilters([
      [
        "the invoice Quillon Trading gave us",
        { search: "Quillon Trading", type: "SALES_INVOICE" },
      ],
      [
        "Show me the PO Barrow & Sons raised",
        { search: "Barrow & Sons", type: "CUSTOMER_PO" },
      ],
      ["my invoices Quillon", { search: "Quillon", type: "SALES_INVOICE" }],
      [
        "invoices Quillon December",
        {
          search: "Quillon",
          type: "SALES_INVOICE",
          documentDateFrom: "2026-12-01",
          documentDateTo: "2026-12-31",
        },
      ],
    ]);
    for (const label of ["Invoice Due Date", "PO Number"]) {
      expect(asked(label), label).toBeNull();
    }
  });

  it("is not a word that only describes the papers, or that no verb of a search comes before", () => {
    for (const question of [
      "find duplicate invoices",
      "Show me all the signed packing lists",
      "which matching documents are there",
      "differences between documents",
      "Will this app save invoices?",
      "Which shipments are missing their AWB?",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });

  it("is looked for beside a number, and never without a word that names it", () => {
    expectFilters([
      [
        "the invoice for PO 4500123 from Quillon",
        { search: "PO 4500123 Quillon", type: "SALES_INVOICE" },
      ],
      ["my documents from customers", {}],
      [
        "invoices from last month",
        {
          type: "SALES_INVOICE",
          documentDateFrom: "2026-12-01",
          documentDateTo: "2026-12-31",
        },
      ],
    ]);
  });

  it("is cut to what the search takes", () => {
    const long = `Aaa${"b".repeat(120)}`;
    expect(filtersOf(`invoices from ${long}`)?.search).toBe(long.slice(0, 100));
  });
});

describe("how it stands with a paper", () => {
  it("is what still waits for a check, what was confirmed, what failed and what is being read", () => {
    expectFilters([
      ["Which documents need checking?", { state: "needs_review" }],
      ["documents waiting for review", { state: "needs_review" }],
      [
        "Which invoices are not confirmed yet?",
        {
          type: "SALES_INVOICE",
          state: "needs_review",
        },
      ],
      ["my unconfirmed POs", { type: "CUSTOMER_PO", state: "needs_review" }],
      [
        "Which invoices from December need checking?",
        {
          type: "SALES_INVOICE",
          state: "needs_review",
          documentDateFrom: "2026-12-01",
          documentDateTo: "2026-12-31",
        },
      ],
      ["Which POs are confirmed?", { type: "CUSTOMER_PO", state: "confirmed" }],
      ["Which of my uploads failed?", { state: "failed" }],
      ["documents which have failed", { state: "failed" }],
      ["Which documents are being read?", { state: "reading" }],
      ["find documents by status needs review", { state: "needs_review" }],
      ["documents with the status confirmed", { state: "confirmed" }],
      [
        "confirmed packing lists from Quillon",
        { search: "Quillon", type: "PACKING_LIST", state: "confirmed" },
      ],
    ]);
  });

  it("is the question itself when one paper is asked about, and then no filter", () => {
    expect(asked("Has PO 4500123 been confirmed?")).toMatchObject({
      filters: { search: "PO 4500123" },
      then: "read-only-one",
    });
    expect(asked("Is the invoice from Quillon confirmed?")).toMatchObject({
      filters: { search: "Quillon", type: "SALES_INVOICE" },
      then: "read-only-one",
    });
    // Several are asked for again.
    expect(asked("Are any invoices from Quillon confirmed?")).toMatchObject({
      filters: { search: "Quillon", type: "SALES_INVOICE", state: "confirmed" },
      then: "list",
    });
    expect(
      asked("Have I got any invoices that are not confirmed?"),
    ).toMatchObject({
      filters: { type: "SALES_INVOICE", state: "needs_review" },
      then: "list",
    });
  });
});

describe("the time", () => {
  it("is the date printed on the paper", () => {
    expect(asked("invoices from Quillon dated in December")).toEqual({
      filters: {
        search: "Quillon",
        type: "SALES_INVOICE",
        documentDateFrom: "2026-12-01",
        documentDateTo: "2026-12-31",
      },
      then: "list",
      time: "none",
    });
    expect(asked("my uploads dated in December")).toMatchObject({
      filters: { documentDateFrom: "2026-12-01", documentDateTo: "2026-12-31" },
      time: "none",
    });
    expect(asked("last December's invoices")).toEqual({
      filters: {
        type: "SALES_INVOICE",
        documentDateFrom: "2026-12-01",
        documentDateTo: "2026-12-31",
      },
      then: "list",
      time: "none",
    });
    expect(asked("What have I uploaded?")?.time).toBe("none");
  });

  it("tells one paper from the others, when nothing more is said of it", () => {
    for (const question of [
      "find the PO dated 18 December 2026",
      "Show me the PO of 18 December",
      "the PO from 18 December",
    ]) {
      expect(asked(question), question).toEqual({
        filters: {
          type: "CUSTOMER_PO",
          documentDateFrom: "2026-12-18",
          documentDateTo: "2026-12-18",
        },
        then: "list",
        time: "none",
      });
    }
    for (const question of [
      "Is the invoice due in December?",
      "Has the PO from December been paid?",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });

  it("is left out and said when the day a paper came in is meant", () => {
    for (const question of [
      "What did I upload today?",
      "Which documents came in this week?",
      "uploads from last week",
      "Which POs were uploaded in December?",
      "What did I upload on Monday?",
      "Show me today's documents",
      "this morning's uploads",
      "Which papers came in this afternoon?",
    ]) {
      expect(asked(question)?.time, question).toBe("upload-day");
      const filters = filtersOf(question);
      expect(filters?.documentDateFrom, question).toBeUndefined();
      // A time of the day is the name of no company.
      expect(filters?.search, question).toBeUndefined();
    }
  });

  it("is left out and said when the rules cannot tell which one is meant", () => {
    expect(asked("invoices from Quillon in the last quarter")).toMatchObject({
      filters: { search: "Quillon", type: "SALES_INVOICE" },
      time: "unclear",
    });
    expect(asked("Show me the invoices from Monday")).toEqual({
      filters: { type: "SALES_INVOICE" },
      then: "list",
      time: "unclear",
    });
    // Nobody said which day it is.
    expect(
      papersAskedOf("invoices from Quillon in December", null),
    ).toMatchObject({
      filters: { search: "Quillon", type: "SALES_INVOICE" },
      time: "unclear",
    });
  });
});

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
      "how many packing lists from Quillon do I have",
      "packing lists from Quillon",
      "all the latest packing lists from Quillon",
    ]) {
      expect(filtersOf(question), question).toEqual({
        search: "Quillon",
        type: "PACKING_LIST",
      });
    }
    for (const question of [
      "I got the packing lists from Quillon",
      "We checked the packing lists from Quillon",
      "They want the packing lists from Quillon",
      "I asked Priya to find the packing lists from Quillon",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });
});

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
      // Here "last" belongs to the month, and there to the POs.
      "Find last December's invoice from Quillon",
      "Find the last POs and the invoice",
      "What is the latest news on the invoice from Quillon?",
    ]) {
      expect(thenOf(question), question).toBe("list");
    }
  });

  it("is read when the newest one is meant, whatever else narrows it", () => {
    for (const [question, filters] of [
      ["What is in my latest upload?", {}],
      ["What does the document I uploaded say?", {}],
      [
        "Read the last invoice from Quillon",
        { search: "Quillon", type: "SALES_INVOICE" },
      ],
      // The words of a name do not stand between.
      [
        "the latest Quillon Trading invoice",
        { search: "Quillon Trading", type: "SALES_INVOICE" },
      ],
      [
        "find my last Barrow & Sons Trading waybill",
        { search: "Barrow & Sons Trading", type: "AWB" },
      ],
    ] as const) {
      expect(asked(question), question).toMatchObject({
        filters,
        then: "read-newest",
      });
    }
  });

  it("is offered when the newest one is to be opened", () => {
    expect(asked("Open my latest upload")).toMatchObject({
      filters: {},
      then: "offer-newest",
    });
    expect(thenOf("please open the last invoice from Quillon")).toBe(
      "offer-newest",
    );
  });

  it("is read when what stands on it is asked, if there is only one", () => {
    for (const question of [
      "What does the packing list for PO 4500123 say?",
      "What is on PK-5512?",
      "Read the invoice from Quillon",
      "Summarise PK-5512",
      "What is the total on the invoice from Quillon?",
    ]) {
      expect(thenOf(question), question).toBe("read-only-one");
    }
    for (const question of [
      "Show me page 2 of PK-5512",
      "Show me page 2, PK-5512",
    ]) {
      expect(asked(question), question).toMatchObject({
        filters: { search: "PK-5512" },
        then: "read-only-one",
        page: 2,
      });
    }
    expect(asked("my newest packing list page 2")).toMatchObject({
      filters: { type: "PACKING_LIST" },
      then: "read-newest",
      page: 2,
    });
    expect(asked("Show me PK-5512")).not.toHaveProperty("page");
  });
});

describe("a question about one paper", () => {
  const DATED: Filters = {
    type: "CUSTOMER_PO",
    documentDateFrom: "2026-12-18",
    documentDateTo: "2026-12-18",
  };

  it.each<[string, Filters]>([
    ["What is the total on my latest upload?", {}],
    ["Summarise my latest upload", {}],
    ["Does my last upload have a PO number?", {}],
    ["How many pages has the file I uploaded?", {}],
    ["What did the AI find in the last document?", {}],
    ["I'd like to see the newest upload", {}],
    ["the latest packing list", { type: "PACKING_LIST" }],
    ["What does the last PO say about delivery?", { type: "CUSTOMER_PO" }],
    // What stands on it is no kind of its own.
    ["What is the PO number on my last invoice?", { type: "SALES_INVOICE" }],
    // What is asked of it does not choose it.
    ["What needs checking on my last upload?", {}],
    ["Is my last upload confirmed?", {}],
    [
      "What is the total of the invoice I uploaded yesterday?",
      { type: "SALES_INVOICE" },
    ],
    [
      "What is in my last confirmed invoice?",
      { type: "SALES_INVOICE", state: "confirmed" },
    ],
    [
      "What is in my last unconfirmed invoice?",
      { type: "SALES_INVOICE", state: "needs_review" },
    ],
  ])("reads the newest: %s", (question, filters) => {
    expect(asked(question)).toMatchObject({ filters, then: "read-newest" });
    expect(filtersOf(question)).toEqual(filters);
  });

  it.each<[string, Filters]>([
    ["What type is my upload?", {}],
    ["What is the status of my invoice?", { type: "SALES_INVOICE" }],
    ["What is the PO number of PK-5512?", { search: "PK-5512" }],
    ["What type is scan_0032.pdf?", { search: "scan_0032.pdf" }],
    ["What is the total on the PO of 18 December?", DATED],
    ["Summarise the PO of 18 December", DATED],
  ])("reads it if there is only one: %s", (question, filters) => {
    expect(asked(question)).toMatchObject({ then: "read-only-one" });
    expect(filtersOf(question)).toEqual(filters);
  });

  it("is offered when it is to be opened, without a word of whose it is", () => {
    expect(asked("Open the last packing list")).toMatchObject({
      filters: { type: "PACKING_LIST" },
      then: "offer-newest",
    });
    expect(asked("Open the latest upload")).toMatchObject({
      filters: {},
      then: "offer-newest",
    });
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
        const question = way.replace(/\bit\b/, paper);
        expect(filtersOf(question), question).toEqual({});
      }
    }
  });

  it("is left to the guide when it asks how the app treats it", () => {
    for (const question of [
      "Who can see my upload?",
      "What happens to my upload?",
      "What does the AI do with my document?",
      "What is my upload limit?",
      "What type of document should I upload?",
      "What does confirmed mean on my documents?",
      "What is on the documents page?",
      "Explain my upload page",
      "Explain the packing list",
      "What is the invoice number?",
      "I uploaded the invoice, but it read none of the fields",
      "I have sent our purchase order to the supplier",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });
});

describe("a question that asks for no paper", () => {
  it("is about the app, or a task that the guide has", () => {
    for (const question of [
      "How do I upload a packing list?",
      "Can I upload invoices from Quillon?",
      "I need to print the packing list for PO 4500123",
      "Where do I have to send the invoice from Quillon?",
      "I want to upload the packing list for PO 4500123",
    ]) {
      expect(asked(question), question).toBeNull();
    }
    // "How many" is not how a thing is done.
    expect(filtersOf("How many invoices do I have from Quillon?")).toEqual({
      search: "Quillon",
      type: "SALES_INVOICE",
    });
  });

  it("is about an upload with which something is the matter", () => {
    for (const question of [
      "I uploaded the wrong invoice from Quillon",
      "Why was my upload refused?",
      "My last document is stuck",
      "My upload failed",
      "the upload that failed",
      "Delete PK-5512",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });

  it("is about an order by its own number, or what its own record tells", () => {
    for (const question of [
      "SO-0051",
      "Where is SO-0051?",
      "What is the total on the invoice of SO-0051?",
      "Has the invoice for SO-0051 been paid?",
      "Which customer is the packing list of SO-0051 for?",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });

  it("only speaks of papers, or says something that no search can follow", () => {
    for (const question of [
      "The customer sent the invoice twice",
      "What is a packing list?",
      "Which invoices are overdue?",
      "Is there a packing list?",
      "invoices",
      "Which of my uploads has this part number on it?",
      "The PO is already confirmed",
      "PO already confirmed",
      "Is the invoice from December confirmed by Finance?",
      "I need the invoice today",
      "Which POs came in twice today?",
      // The search takes no single letter.
      "find the PO from B",
      "Hello",
      "",
    ]) {
      expect(asked(question), question).toBeNull();
    }
  });
});

describe("the order that a question names", () => {
  const orderIn = (question: string) => asked(question)?.order;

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
      expect(orderIn(question), question).toEqual({ by: "po", no });
    }
  });

  it("is named by its own number, which comes before a PO number", () => {
    for (const question of [
      "the packing list of so-0051",
      "SO-0051's packing list",
      "the customer PO of SO-0051",
      "the packing list for PO-BD-4380 of SO-0051",
      "the packing list of SO-0051, like the one of SO-0052",
    ]) {
      expect(orderIn(question), question).toEqual({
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
      expect(asked(question), question).not.toBeNull();
      expect(orderIn(question), question).toBeUndefined();
    }
  });

  it("comes first when it is asked how the order stands, and else its papers do", () => {
    for (const [question, first] of [
      ["What is the status of PO 4500123?", true],
      ["Is PO 4500123 paid?", true],
      ["Has PO-4500123 shipped?", true],
      ["Why is PO 4500123 late?", true],
      ["Which order is PO-BD-4380?", true],
      ["Has the invoice for PO 4500123 been paid?", true],
      ["the invoice for PO 4500123 that is paid", undefined],
      ["the shipping documents for PO 4500123", undefined],
      ["purchase order 4500123", undefined],
      ["Has PO 4500123 been confirmed?", undefined],
      ["the documents of the order with PO 4500123", undefined],
    ] as const) {
      expect(asked(question)?.order?.no, question).toMatch(/4500123|BD-4380/);
      expect(asked(question)?.orderFirst, question).toBe(first);
    }
    // With no order named, it is asked how the upload stands.
    const ofAnUpload = asked("What is the status of my last upload?");
    expect(ofAnUpload?.then).toBe("read-newest");
    expect(ofAnUpload).not.toHaveProperty("orderFirst");
  });
});

describe("a question of several sentences", () => {
  it("is searched for by the first sentence that asks for papers", () => {
    expectFilters([
      [
        "Hi Spark. I am looking for something. Find PK-5512. Or PK-5513.",
        { search: "PK-5512" },
      ],
      [
        "A customer called.\nCan you find the invoice from Quillon?",
        { search: "Quillon", type: "SALES_INVOICE" },
      ],
    ]);
  });
});
