import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectLeftOut,
  expectNone,
  expectSearches,
  wantedIn,
} from "../testing/spark-asked.contract.js";

const INVOICE = "SALES_INVOICE";
const PO = "CUSTOMER_PO";
const DECEMBER = {
  documentDateFrom: "2026-12-01",
  documentDateTo: "2026-12-31",
} as const;

describe("the time", () => {
  it("is the date printed on the paper", () => {
    for (const [question, filters] of [
      [
        "invoices from Quillon dated in December",
        { search: "Quillon", type: INVOICE, ...DECEMBER },
      ],
      ["my uploads dated in December", DECEMBER],
      ["last December's invoices", { type: INVOICE, ...DECEMBER }],
      ["invoices from last month", { type: INVOICE, ...DECEMBER }],
      ["invoices from the month of December", { type: INVOICE, ...DECEMBER }],
      ["the 12/2026 invoices", { type: INVOICE, ...DECEMBER }],
      // It is the PO's own, and when it was sent is as good as its date.
      [
        "the PO that Quillon sent in December",
        { search: "Quillon", type: PO, ...DECEMBER },
      ],
      [
        "the invoice we made for Quillon in December",
        { search: "Quillon", type: INVOICE, ...DECEMBER },
      ],
      // What joins a paper to its number says nothing of the time behind it.
      [
        "the invoice that mentions PO 4500123 in December",
        { search: "PO 4500123", type: INVOICE, ...DECEMBER },
      ],
      [
        "the invoice from Quillon covering PO 4500123 in December",
        { search: "PO 4500123 Quillon", type: INVOICE, ...DECEMBER },
      ],
    ] as const) {
      expectSearches([[question, filters]]);
      expect(wantedIn(question), question).toMatchObject({
        time: "none",
        leftOut: [],
      });
    }
    expect(wantedIn("What have I uploaded?")?.time).toBe("none");
    // Whose papers they are says nothing of the time behind it.
    const question = "POs from our overseas customers last month";
    expectSearches([[question, { type: PO, ...DECEMBER }]]);
    expectLeftOut([[question, "overseas customers"]]);
  });

  it("is that of the papers that it stands straight before, whatever was said before it", () => {
    const ofQuillon = {
      search: "Quillon",
      type: INVOICE,
      ...DECEMBER,
    } as const;
    for (const question of [
      "Can you open the December invoice from Quillon?",
      "Check if we have the December invoice from Quillon",
      "Did we get the December invoice from Quillon?",
      "Find the December invoice from Quillon in my uploads",
      "Have a look at the December invoice from Quillon",
    ]) {
      expect(wantedIn(question), question).toMatchObject({
        searches: [{ filters: ofQuillon }],
        time: "none",
        leftOut: [],
      });
    }
    expectSearches([
      [
        "Show me the confirmed December POs",
        { type: PO, state: "confirmed", ...DECEMBER },
      ],
      ["the unpaid December invoices from Quillon", ofQuillon],
    ]);
    expectLeftOut([["the unpaid December invoices from Quillon", "unpaid"]]);
    // These came in on that day.
    for (const question of ["my December uploads", "today's invoices"]) {
      expect(wantedIn(question)?.time, question).toBe("upload-day");
    }
  });

  it("tells one paper from the others, when nothing more is said of it", () => {
    for (const question of [
      "find the PO dated 18 December 2026",
      "Show me the PO of 18 December",
      "the PO from 18 December",
    ]) {
      expect(wantedIn(question), question).toEqual({
        searches: [
          {
            filters: {
              type: PO,
              documentDateFrom: "2026-12-18",
              documentDateTo: "2026-12-18",
            },
            then: "list",
          },
        ],
        time: "none",
        leftOut: [],
      });
    }
    expectNone([
      "Is the invoice due in December?",
      "Has the PO from December been paid?",
    ]);
  });

  it("is left out and said when the day a paper came in is meant", () => {
    for (const question of [
      "What did I upload today?",
      "Which documents came in this week?",
      "Which documents arrived in December?",
      "Which papers did we get in December?",
      "the papers we got yesterday",
      "uploads from last week",
      "Which POs were uploaded in December?",
      "What did I upload on Monday?",
      "Show me today's documents",
      "this morning's uploads",
      "Which papers came in this afternoon?",
      "the invoice we received from Quillon in December",
      "Any invoices from Quillon today?",
    ]) {
      expect(wantedIn(question)?.time, question).toBe("upload-day");
      const filters = askedIn(question)?.filters;
      expect(filters?.documentDateFrom, question).toBeUndefined();
      // A time of the day is the name of no company.
      expect(filters?.search ?? "Quillon", question).toBe("Quillon");
    }
    // "Get me" and "have you got" say nothing of a day.
    expectSearches([
      ["get me the POs from December", { type: PO, ...DECEMBER }],
      ["have you got the POs from December?", { type: PO, ...DECEMBER }],
    ]);
  });

  it("is left out and named when it is the day of something else", () => {
    expectLeftOut([
      ["Which invoices from Quillon are due this month?", "due this month"],
      ["Which POs from Quillon ship in January?", "ship in January"],
      ["Which documents were confirmed in December?", "in December"],
      [
        "the PO from Quillon that we approved on 5 December",
        "approved on 5 December",
      ],
      [
        "last week I confirmed a few POs from Quillon, show me those",
        "last week",
      ],
    ]);
    expectSearches([
      ["Which documents were confirmed in December?", { state: "confirmed" }],
    ]);
    expectNone([
      "Which invoices are due this month?",
      "Which invoices were paid in December?",
    ]);
  });

  it("is nothing of the paper when it says how soon somebody wants it", () => {
    const ofQuillon = { search: "Quillon", type: INVOICE } as const;
    for (const question of [
      "I need the invoice from Quillon today",
      "I need the invoice from Quillon by Friday",
      "Please send me the invoice from Quillon by 5 January",
      "Show me the invoice from Quillon before tomorrow",
    ]) {
      expectSearches([[question, ofQuillon]]);
      expect(wantedIn(question), question).toMatchObject({
        time: "none",
        leftOut: [],
      });
    }
    // By a day that is over, nobody can want it: the papers are meant.
    expectSearches([
      [
        "I need the invoices from Quillon until 5 December",
        { ...ofQuillon, documentDateTo: "2026-12-05" },
      ],
    ]);
  });

  it("is left out and said when the rules cannot tell which one is meant", () => {
    expect(wantedIn("invoices from Quillon in the last quarter")).toMatchObject(
      {
        searches: [{ filters: { search: "Quillon", type: INVOICE } }],
        time: "unclear",
      },
    );
    for (const question of [
      "Show me the invoices from Monday",
      "invoices from October and December",
      "invoices dated 32/12",
    ]) {
      expect(wantedIn(question), question).toEqual({
        searches: [{ filters: { type: INVOICE }, then: "list" }],
        time: "unclear",
        leftOut: [],
      });
    }
    // Nobody said which day it is.
    expect(wantedIn("invoices from Quillon in December", null)).toMatchObject({
      searches: [{ filters: { search: "Quillon", type: INVOICE } }],
      time: "unclear",
    });
  });

  it("is not taken from another paper by one that has a time of its own, which no search can follow", () => {
    expectSearches([
      [
        "invoices confirmed in December and POs from October",
        { type: INVOICE, state: "confirmed" },
        {
          type: PO,
          documentDateFrom: "2026-10-01",
          documentDateTo: "2026-10-31",
        },
      ],
      [
        "December's confirmed invoices",
        { type: INVOICE, state: "confirmed", ...DECEMBER },
      ],
    ]);
    expectLeftOut([
      ["invoices confirmed in December and POs from October", "in December"],
      ["December's confirmed invoices"],
    ]);
  });

  it("is a search of its own for each of two that are said apart", () => {
    const october = {
      documentDateFrom: "2026-10-01",
      documentDateTo: "2026-10-31",
    } as const;
    expectSearches([
      [
        "invoices dated in December, and also in October",
        { type: INVOICE, ...DECEMBER },
        { type: INVOICE, ...october },
      ],
      // Nothing parts these two, so only the first is looked for.
      ["December invoices from 2025", { type: INVOICE, ...DECEMBER }],
    ]);
    expectLeftOut([
      ["invoices dated in December, and also in October"],
      ["December invoices from 2025", "from 2025"],
    ]);
  });
});
