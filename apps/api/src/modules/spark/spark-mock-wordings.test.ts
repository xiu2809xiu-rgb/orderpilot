import type { DocumentSearch } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { findOf, paperWith } from "./testing/spark-paper.contract.js";
import {
  askMock,
  firstLooksOf,
  WITHOUT_UPLOADS,
  type Uploads,
  type World,
} from "./testing/spark-mock-world.contract.js";

// What people typed who had never seen the rules. Somebody who read them only
// as a stranger wrote most of these questions, so they are kept here as they
// stand: each is a way to ask that the rules once got wrong (P-97, ADR 0133).

const GUIDE = "search_help";

/** What the mock looks at first: each search of the uploads by its filters, and any other tool by its name. */
const looksAt = (question: string, world?: World): readonly unknown[] =>
  firstLooksOf(question, world).map(({ name, input }) =>
    name === "find_documents" ? input : name,
  );

type Look = DocumentSearch | typeof GUIDE;
/** Each question, and every look that it has to lead to. */
function expectLooks(
  table: readonly (readonly [string, ...Look[]])[],
  world?: World,
): void {
  for (const [question, ...looks] of table) {
    expect(looksAt(question, world), question).toEqual(looks);
  }
}

const ONE = findOf([paperWith()]);
const ONLY_CLOSE = findOf([paperWith()], { close: true });
const NOTHING: Uploads = {
  kind: "nothing",
  documents: 7,
  reading: 0,
  typeOpen: 0,
};
/** What the mock says of a question when each search finds this. */
const said = (question: string, uploads: World["uploads"] = ONE): string =>
  askMock(question, { uploads, orders: [] }).text;

const INVOICE = "SALES_INVOICE";
const LIST = "PACKING_LIST";
const PO = "CUSTOMER_PO";
const DECEMBER = {
  documentDateFrom: "2026-12-01",
  documentDateTo: "2026-12-31",
} as const;

describe("the confirmed papers that somebody needs", () => {
  it("are those that are confirmed, and not those that need confirming", () => {
    const state = "confirmed";
    expectLooks([
      [
        "I need the confirmed PO from Quillon",
        { search: "Quillon", type: PO, state },
      ],
      ["I need the confirmed PO 4500123", { search: "PO 4500123", state }],
      ["I need all confirmed documents", { state }],
      ["I need the checked invoices", { type: INVOICE, state }],
      ["I need the reviewed packing lists", { type: LIST, state }],
      ["I need the POs that are confirmed", { type: PO, state }],
      ["I still need the confirmed invoices", { type: INVOICE, state }],
      ["Show me the confirmed PO", { type: PO, state }],
      ["I'm looking for the confirmed PO", { type: PO, state }],
    ]);
  });

  it("are still those that wait, where the check itself is what is needed", () => {
    const state = "needs_review";
    expectLooks([
      ["Which documents still need checking?", { state }],
      ["Which documents need to be confirmed?", { state }],
      ["Which invoices have yet to be reviewed?", { type: INVOICE, state }],
      ["POs waiting for confirmation", { type: PO, state }],
      ["Which invoices are not yet confirmed?", { type: INVOICE, state }],
      ["invoices that haven't been checked", { type: INVOICE, state }],
      ["Which documents do I still have to check?", { state }],
      ["my unreviewed packing lists", { type: LIST, state }],
    ]);
  });

  it("are not chosen by a check that is only why somebody wants one", () => {
    expectLooks([
      [
        "I need to check the invoice from Quillon",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "Can you check if we have the PO from Quillon?",
        { search: "Quillon", type: PO },
      ],
    ]);
  });
});

describe("a 'not' in a question", () => {
  it("is never passed over: the guide answers what the rules cannot follow", () => {
    for (const question of [
      "Which uploads are not from Quillon?",
      "Show me the documents that are not invoices",
      "Show me my documents but not the invoices",
      "Show me the invoices not in December",
      "Which POs have no packing list?",
      "Show me the POs without a packing list",
      "All documents except the invoices from Quillon",
      "Show me the documents other than invoices",
      "Which invoices never came from Quillon?",
      "Which POs from Quillon don't have a date?",
      "Neither the PO nor the invoice from Quillon",
      "None of the invoices from Quillon",
      "I have the PO from Quillon, but I need its packing list",
    ]) {
      expect(looksAt(question), question).toEqual([GUIDE]);
    }
  });

  it("turns round what needs a check", () => {
    for (const question of [
      "Which documents don't need checking?",
      "Which documents no longer need checking?",
      "Which documents do I not need to check?",
    ]) {
      expect(looksAt(question), question).toEqual([{ state: "confirmed" }]);
    }
  });

  it("is no denial when somebody only asks that way", () => {
    expectLooks([
      [
        "Don't we have an invoice from Quillon?",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "I can't find the invoice from Quillon",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "Show me my documents, but only the invoices from Quillon",
        { search: "Quillon", type: INVOICE },
      ],
      ["Find invoice no. 88020", { search: "88020", type: INVOICE }],
    ]);
  });
});

describe("what a paper is wanted for", () => {
  const LIST_OF_THE_PO = { search: "PO 4500123", type: LIST } as const;

  it("is no name, and nothing is said of it", () => {
    for (const why of [
      "for the meeting",
      "for my report",
      "for the bank",
      "for our records",
      "for a customer",
      "for the audit in March",
      "for customs",
      "for reference",
      "by noon",
      "by tomorrow",
      "before lunch",
      "before the meeting",
      "by the end of the day",
      "please, it is for my boss",
      "because the customer called",
      "so that I can answer them",
      "to send to the customer",
      "to compare the quantities",
    ]) {
      const question = `I need the packing list of PO 4500123 ${why}`;
      expect(looksAt(question), question).toEqual([LIST_OF_THE_PO]);
      expect(said(question), question).toBe(
        "I found this packing list for PO 4500123.",
      );
    }
    expectLooks([
      [
        "I need the Quillon invoice for my report",
        { search: "Quillon", type: INVOICE },
      ],
      [
        "Quillon's invoice for the meeting tomorrow",
        { search: "Quillon", type: INVOICE },
      ],
    ]);
  });
});

describe("a word that no search can follow", () => {
  it("is named in the answer, as it was typed", () => {
    const OF_QUILLON = "I found this invoice for Quillon.";
    for (const [question, text] of [
      [
        "packing list for the amended PO 4500123",
        'I found this packing list for PO 4500123. I left "amended" out of the search.',
      ],
      [
        // The state is the PO's, and not the packing list's.
        "packing list for the confirmed PO 4500123",
        'I found this packing list for PO 4500123. I left "confirmed" out of the search.',
      ],
      [
        "Which invoices from Quillon are overdue?",
        `${OF_QUILLON} I left "overdue" out of the search.`,
      ],
      [
        "Which invoices from Quillon are unpaid?",
        `${OF_QUILLON} I left "unpaid" out of the search.`,
      ],
      [
        "Which POs from Quillon are over 50,000 USD?",
        'I found this PO for Quillon. I left "over 50,000 USD" out of the search.',
      ],
      [
        "Which POs in December were cancelled?",
        'I found this PO dated in December 2026. I left "cancelled" out of the search.',
      ],
      [
        "Show me the oldest invoice from Quillon",
        `${OF_QUILLON} I left "oldest" out of the search.`,
      ],
      [
        "Find the urgent invoice from Quillon for 24-inch monitors",
        `${OF_QUILLON} I left "urgent" and "24-inch monitors" out of the search.`,
      ],
    ] as const) {
      expect(said(question), question).toBe(text);
    }
  });

  it("leaves the question to the guide when nothing else narrows it", () => {
    for (const question of [
      "Which invoices are overdue?",
      "Show me my oldest document",
      "Show me the biggest PO",
      "Which invoices are over 50,000 USD?",
      "my urgent POs",
    ]) {
      expect(looksAt(question), question).toEqual([GUIDE]);
    }
  });

  it("is said of nothing found as well", () => {
    expect(said("Which invoices from Quillon are overdue?", NOTHING)).toBe(
      'I found no invoice for Quillon among the uploads I can look through. I left "overdue" out of the search.',
    );
  });
});

describe("a word in small letters that may be a company", () => {
  it("is looked for straight behind from, for or of, and the answer is true whatever it was", () => {
    expectLooks([
      ["invoices from quillon", { search: "quillon", type: INVOICE }],
      ["Which POs are for monitors?", { search: "monitors", type: PO }],
      ["invoices sent by quillon", { search: "quillon", type: INVOICE }],
    ]);
    expect(said("invoices from quillon")).toBe(
      'I found this invoice with "quillon" in its number, company or part numbers.',
    );
    const none =
      'I found no PO with "monitors" in its number, company or part numbers';
    expect(said("Which POs are for monitors?", NOTHING)).toBe(
      `${none} among the uploads I can look through.`,
    );
    expect(said("Which POs are for monitors?", ONLY_CLOSE)).toBe(`${none}.`);
  });

  it("is none beside a company with a capital, or beside a number", () => {
    expectLooks([
      ["Quillon invoices for laptops", { search: "Quillon", type: INVOICE }],
      [
        "the packing list for PO 4500123 for laptops",
        { search: "PO 4500123", type: LIST },
      ],
    ]);
    expect(said("the packing list for PO 4500123 for laptops")).toBe(
      'I found this packing list for PO 4500123. I left "laptops" out of the search.',
    );
  });
});

describe("more papers than one", () => {
  it("are more searches than one, because no paper holds both numbers", () => {
    expectLooks([
      [
        "packing list PK-5512 and packing list PK-9001",
        { search: "PK-5512", type: LIST },
        { search: "PK-9001", type: LIST },
      ],
      [
        "the invoice 88020 and the packing list PK-5512",
        { search: "88020", type: INVOICE },
        { search: "PK-5512", type: LIST },
      ],
      [
        "the packing lists for PO 4500123 and for PO 7700412",
        { search: "PO 4500123", type: LIST },
        { search: "PO 7700412", type: LIST },
      ],
      [
        "Show me packing lists of Quillon and Barrow",
        { search: "Quillon", type: LIST },
        { search: "Barrow", type: LIST },
      ],
    ]);
  });

  it("are said one after the other, each in its own words", () => {
    const uploads = ({ search }: DocumentSearch) =>
      search === "PK-5512" ? ONE : NOTHING;
    expect(said("packing list PK-5512 and packing list PK-9001", uploads)).toBe(
      "I found this packing list for PK-5512. I found no packing list for PK-9001 among the uploads I can look through.",
    );
  });
});

describe("a number with a kind straight before it", () => {
  it("is a paper of that kind, whatever else is asked of it", () => {
    expectLooks([
      [
        "Which PO is the invoice 88020 for?",
        { search: "88020", type: INVOICE },
      ],
      [
        "Which packing list belongs to invoice no. 88020?",
        { search: "88020", type: INVOICE },
      ],
      // A PO number is on every paper of that PO.
      [
        "Which invoice belongs to PO 4500123?",
        { search: "PO 4500123", type: INVOICE },
      ],
    ]);
  });

  it("may have its sign or a short word between them", () => {
    expectLooks([
      ["PO# 4500123", { search: "PO 4500123" }],
      ["Invoice# 88020", { search: "88020", type: INVOICE }],
      ["Invoice#88020", { search: "88020", type: INVOICE }],
      ["inv 88020", { search: "88020", type: INVOICE }],
      [
        "the packing list for PO# 4500123",
        { search: "PO 4500123", type: LIST },
      ],
    ]);
  });
});

describe("a near paper", () => {
  it("is never the reason to say that the number is not there: its kind may be all that is missing", () => {
    expect(said("The packing list for PO 4500123", ONLY_CLOSE)).toBe(
      "I found no packing list for PO 4500123. No order has that PO number.",
    );
    expect(said("Find PO 4500123", ONLY_CLOSE)).toBe(
      "I found no document for PO 4500123. No order has that PO number either.",
    );
  });
});

describe("a time that is not printed on the paper", () => {
  it("is left out and named, when it says when something was paid, shipped or due", () => {
    for (const [question, leftOut] of [
      ["Which invoices from Quillon are due this month?", "due this month"],
      [
        "Which invoices from Quillon have to be paid by 5 January?",
        "paid by 5 January",
      ],
      ["Which invoices from Quillon ship in January?", "ship in January"],
      [
        "Which invoices from Quillon were cancelled in December?",
        "cancelled in December",
      ],
    ] as const) {
      expect(looksAt(question), question).toEqual([
        { search: "Quillon", type: INVOICE },
      ]);
      expect(said(question), question).toBe(
        `I found this invoice for Quillon. I left "${leftOut}" out of the search.`,
      );
    }
    for (const question of [
      "Which invoices are due this month?",
      "Which invoices have to be paid by 5 January?",
      "Which POs ship in January?",
      "Which invoices were paid in December?",
    ]) {
      expect(looksAt(question), question).toEqual([GUIDE]);
    }
  });

  it("is left out and named, when it says when a paper was confirmed", () => {
    expect(said("Which documents were confirmed in December?")).toBe(
      'I found this confirmed document. I left "in December" out of the search.',
    );
  });

  it("is the day a paper came in, which the answer says it cannot search by", () => {
    for (const question of [
      "Which documents arrived in December?",
      "Which papers did we get in December?",
      "Which documents did I receive this week?",
      "the papers we got yesterday",
    ]) {
      expect(looksAt(question), question).toEqual([{}]);
      expect(said(question), question).toBe(
        "This is the one upload I can look through. I can search by the date printed on a paper, not by the day it came in.",
      );
    }
  });
});

describe("a date", () => {
  it("is the one that is meant, on both sides of the new year", () => {
    const until = "invoices until 31 December";
    const type = INVOICE;
    expectLooks([[until, { type, documentDateTo: "2026-12-31" }]], {
      today: "2026-12-20",
    });
    expectLooks([
      [until, { type, documentDateTo: "2026-12-31" }],
      ["invoices since 20 December", { type, documentDateFrom: "2026-12-20" }],
      [
        "invoices on 5 January",
        {
          type,
          documentDateFrom: "2026-01-05",
          documentDateTo: "2026-01-05",
        },
      ],
    ]);
  });

  it("is read in the short ways that people write one", () => {
    const day = (date: string): DocumentSearch => ({
      type: PO,
      documentDateFrom: date,
      documentDateTo: date,
    });
    expectLooks([
      ["Show me the POs dated 2/12", day("2026-12-02")],
      ["Show me the POs dated 2/12/26", day("2026-12-02")],
      ["Show me the POs dated 12-12-2026", day("2026-12-12")],
      ["Show me the POs of 2.12.26", day("2026-12-02")],
      ["Show me the POs from 12/2026", { type: PO, ...DECEMBER }],
    ]);
  });

  it("is never looked for as a number, even when no calendar has it", () => {
    expectLooks([["Show me the POs dated 32/12", { type: PO }]]);
    expect(said("Show me the POs dated 32/12")).toBe(
      "I found this PO. I could not tell which dates you mean, so I left them out.",
    );
  });

  it("is unclear when two months are named that do not follow each other", () => {
    for (const months of ["December and October", "October and December"]) {
      const question = `invoices from ${months}`;
      expect(looksAt(question), question).toEqual([{ type: INVOICE }]);
      expect(said(question), question).toContain(
        "I could not tell which dates you mean",
      );
    }
  });
});

describe("a question about the app, or a task", () => {
  it("is left to the guide, though it names papers", () => {
    for (const question of [
      "Which invoices are posted to Business Central?",
      "What papers does a shipment to India need?",
      "Do I need to check every document?",
      "Do you read scans?",
      "Can you read PDFs?",
      "What can you do with my documents?",
      "Generate a proforma invoice for SO-0041",
      "Please prepare the packing list for PO 4500123",
      "I need to produce an invoice for PO 4500123",
    ]) {
      expect(looksAt(question), question).toEqual([GUIDE]);
    }
  });

  it("is a search all the same when it names whose papers, or which", () => {
    expectLooks([
      [
        "Can you find invoices from Quillon?",
        { search: "Quillon", type: INVOICE },
      ],
      ["Do you have PO 4500123?", { search: "PO 4500123" }],
      [
        "Which invoices were sent to Quillon?",
        { search: "Quillon", type: INVOICE },
      ],
    ]);
  });

  it("goes to the guide first for a role that uploads nothing, unless an order is named", () => {
    const tools = WITHOUT_UPLOADS;
    for (const question of [
      "Which documents can you read?",
      "What can you do with my documents?",
      "Find HX-MK-750B",
      "Invoices from Halvorn in December",
    ]) {
      expect(looksAt(question, { tools }), question).toEqual([GUIDE]);
    }
    expect(looksAt("The packing list for PO 4500123", { tools })).toEqual([
      "find_orders",
    ]);
  });
});

describe("everything of one company", () => {
  it("is papers, when the company is named", () => {
    expectLooks([
      ["anything from Quillon", { search: "Quillon" }],
      ["Show me everything from Quillon", { search: "Quillon" }],
      ["Do we have anything for PO 4500123?", { search: "PO 4500123" }],
    ]);
    for (const question of ["Is there anything new?", "Show me everything"]) {
      expect(looksAt(question), question).toEqual([GUIDE]);
    }
  });
});
