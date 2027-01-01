import type { DocumentSearch } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { wantedIn } from "../testing/spark-asked.contract.js";

// Questions that are put together from parts whose meaning is known. Each part is
// simple, and it is the way they meet that is tried: a month between a state and
// its paper, a verb before a company, two papers that differ in all they say.

/** Some words of a question, and what they say of the papers. */
type Part = readonly [words: string, means: DocumentSearch];

const NOTHING: Part = ["", {}];
const DECEMBER = {
  documentDateFrom: "2026-12-01",
  documentDateTo: "2026-12-31",
} as const;
const NOVEMBER = {
  documentDateFrom: "2026-11-01",
  documentDateTo: "2026-11-30",
} as const;

/** What may stand before the papers, and for each place all that can be said there. */
const BEFORE: readonly (readonly Part[])[] = [
  [NOTHING, ["Quillon", { search: "Quillon" }]],
  [
    NOTHING,
    ["confirmed", { state: "confirmed" }],
    ["unchecked", { state: "needs_review" }],
  ],
  [NOTHING, ["December", DECEMBER]],
  [
    ["POs", { type: "CUSTOMER_PO" }],
    ["packing lists", { type: "PACKING_LIST" }],
    ["documents", {}],
  ],
];
const SENDERS: readonly Part[] = [
  NOTHING,
  ["from Barrow & Finch", { search: "Barrow & Finch" }],
];
const DATES: readonly Part[] = [
  NOTHING,
  ["in December", DECEMBER],
  ["from last month", DECEMBER],
];
const CLAUSES: readonly Part[] = [
  NOTHING,
  ["that need checking", { state: "needs_review" }],
  ["that are confirmed", { state: "confirmed" }],
];

/** One part for each place, in every way in which no two of them say the same sort of thing. */
const putTogether = (places: readonly (readonly Part[])[]): readonly Part[] => {
  const withOne = (
    [said, meant]: Part,
    parts: readonly Part[],
  ): readonly Part[] =>
    parts
      .filter(([, means]) => !Object.keys(means).some((key) => key in meant))
      .map(([words, means]) => [
        `${said} ${words}`.trim(),
        { ...meant, ...means },
      ]);
  let all: readonly Part[] = [NOTHING];
  for (const parts of places) all = all.flatMap((one) => withOne(one, parts));
  return all;
};

const PAPERS = [
  ...putTogether([...BEFORE, SENDERS, DATES, CLAUSES]),
  ...putTogether([...BEFORE, DATES.slice(1), SENDERS.slice(1), CLAUSES]),
].filter(([, means]) => Object.keys(means).length > 1);

describe("papers that are told by parts which each are understood", () => {
  it("are many", () => {
    expect(PAPERS.length).toBe(201);
  });

  it.each([
    "Show me the",
    "Get me the",
    "Can I get the",
    "I need the",
    "Let me see the",
    "Check the",
    "Open the",
    "Did we get any",
    "How many",
  ])("are looked for by all of them: %s ...", (asks) => {
    for (const [words, means] of PAPERS) {
      const question = `${asks} ${words}`;
      expect(wantedIn(question), question).toMatchObject({
        searches: [{ filters: means }],
        time: "none",
        leftOut: [],
      });
      expect(wantedIn(question)?.searches[0]?.filters, question).toEqual(means);
    }
  });
});

/** Each of them says by itself which papers are meant. */
const TWO: readonly Part[] = [
  ["the invoices from Quillon", { search: "Quillon", type: "SALES_INVOICE" }],
  ["Barrow's POs", { search: "Barrow", type: "CUSTOMER_PO" }],
  [
    "the packing list for PO 4500123",
    { search: "PO 4500123", type: "PACKING_LIST" },
  ],
  ["PO 7700412", { search: "PO 7700412" }],
  ["invoice 88020", { search: "88020", type: "SALES_INVOICE" }],
  ["the unconfirmed POs", { state: "needs_review", type: "CUSTOMER_PO" }],
  [
    "the PIs that need checking",
    { state: "needs_review", type: "PROFORMA_INVOICE" },
  ],
  ["the packing lists from December", { type: "PACKING_LIST", ...DECEMBER }],
  ["the November invoices", { type: "SALES_INVOICE", ...NOVEMBER }],
  [
    "Quillon's packing lists in December",
    { search: "Quillon", type: "PACKING_LIST", ...DECEMBER },
  ],
  [
    "the confirmed POs from Barrow in November",
    {
      search: "Barrow",
      type: "CUSTOMER_PO",
      state: "confirmed",
      ...NOVEMBER,
    },
  ],
  ["my last packing list", { type: "PACKING_LIST" }],
];

describe("two papers in one question", () => {
  it.each([" and ", ", and ", " or ", " as well as "])(
    "are looked for each, with all that is said of it: '%s'",
    (join) => {
      for (const one of TWO) {
        for (const two of TWO.filter((other) => other !== one)) {
          const question = `Show me ${one[0]}${join}${two[0]}`;
          const wanted = wantedIn(question);
          const filters = wanted?.searches.map((asked) => asked.filters);
          expect(filters, question).toHaveLength(2);
          for (const [, means] of [one, two]) {
            expect(filters, question).toContainEqual(
              expect.objectContaining(means),
            );
          }
          expect(wanted?.leftOut, question).toEqual([]);
        }
      }
    },
  );
});
