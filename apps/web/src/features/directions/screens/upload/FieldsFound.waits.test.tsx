import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { createQueryClient } from "@/lib/query";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { holdBack as holdBackAt } from "@/test/holdBack";
import { must } from "@/test/must";
import { FieldsFound } from "./FieldsFound";
import { fieldsView, serveFields } from "./fieldsHarness";
import { payeeView, servePayee, serveVendors } from "./payeeHarness";
import { serveConfirmed, serveReview, SUPPORT_ID } from "./reviewHarness";
import {
  fieldList,
  loadWords,
  mountReview,
  screen,
  signIn,
} from "./reviewMount";
import { SheetSummary } from "./SheetSummary";
import { classification } from "./typeHarness";
import { documentView, servePages, STORED_ID } from "./uploadHarness";

beforeAll(loadWords);
beforeEach(() => {
  FakeResizeObserver.width = 480;
});
afterEach(() => {
  signIn(null);
});

/** Keeps one of the document's answers back until the test lets it come. */
const holdBack = (path: "fields" | "payee" | "pages") =>
  holdBackAt(`*/api/v1/documents/:id/${path}`);

const A_BLOCK = '[data-slot="skeleton"]';

/** What each line says, a grey block for one that is on its way. */
const wordsOf = (lines: Iterable<Element>) =>
  [...lines]
    .filter((line) => line.tagName !== "svg")
    .map((line) =>
      line.querySelector(A_BLOCK) ? "a grey block" : line.textContent,
    );

/** The lines of the green message over a confirmed document. */
const linesOf = (words: HTMLElement) =>
  wordsOf(must(words.closest('[data-slot="alert"]')).children);

const headOf = () => must(document.querySelector('[data-slot="fields-head"]'));

/** The lines that are in view over the page of a document to decide. */
const shownIn = (all: Element) =>
  must(all.querySelector('[role="status"]')).children;

/** All that those lines hold, the words that a grey block is as long as too. */
const linesInView = () =>
  [...shownIn(headOf())].map(({ textContent }) => textContent);

/** The lines over the page of a document to decide: the ones in view, and the ones behind "How this was read". */
function head() {
  const all = headOf();
  return {
    inView: wordsOf(shownIn(all)),
    folded: wordsOf(must(all.querySelector("details > div")).children),
  };
}

const READ = "Read 2 pages and 2 pieces of text";
const CONFIDENCE =
  "Confidence is what the reader reported, lowered by what the page shows. It is not a measured accuracy.";
const DECIDED = {
  decidedAt: "2026-12-27T03:00:00.000Z",
  decidedById: SUPPORT_ID,
};
const PI = classification({
  decision: { type: "PROFORMA_INVOICE", ...DECIDED },
});

describe("a stored document while its fields are on their way", () => {
  it("says at once what is true of every document, and keeps a line for each thing it does not know yet", async () => {
    const stand = serveReview();
    must(stand.fields[0]).review.status = "CONFIRMED";
    const come = holdBack("fields");
    mountReview();
    const known = await screen.findByText(READ);
    // The page stands under them, so the blocks do not shimmer.
    expect(
      document.querySelectorAll('[data-slot="fields-head"] .dx-shimmer'),
    ).toHaveLength(0);
    // Whether anything is decided is not known either, so nothing is said of it.
    expect(head()).toEqual({
      inView: ["a grey block", "a grey block"],
      folded: [READ, "a grey block", CONFIDENCE],
    });
    come();
    await fieldList();
    expect(head()).toEqual({
      inView: [
        "Found 7 fields. 3 to check first.",
        "Your decisions are saved, and no order is made.",
      ],
      folded: [READ, "Read by: Mock AI, by fixed rules", CONFIDENCE],
    });
    expect(known).toBeInTheDocument();
  });

  it.each([
    ["nothing is decided", "PENDING"],
    ["somebody decided some of it", "CONFIRMED"],
  ] as const)(
    "says from the start to a role that may not decide what it says when %s, or the page would move on a phone",
    async (_, status) => {
      const stand = serveReview();
      must(stand.fields[0]).review.status = status;
      const come = holdBack("fields");
      mountReview({ role: "WAREHOUSE" });
      await screen.findByText(READ);
      const notYet = "It is not confirmed yet, and no order is made.";
      expect(head().inView).toEqual(["a grey block", notYet]);
      come();
      await fieldList();
      expect(head().inView).toEqual([
        "Found 7 fields. 3 to check first.",
        notYet,
      ]);
    },
  );

  it.each([
    ["nothing is decided", "PENDING"],
    ["some of it is decided", "CONFIRMED"],
  ] as const)(
    "keeps a line as long as what it says of the decisions when %s, or the page would move on a phone",
    async (_, status) => {
      const stand = serveReview();
      must(stand.fields[0]).review.status = status;
      const come = holdBack("fields");
      mountReview();
      await screen.findByText(READ);
      const [, kept] = linesInView();
      come();
      await fieldList();
      const [, said] = linesInView();
      const more = must(said).length - must(kept).length;
      expect(Math.abs(more)).toBeLessThanOrEqual(1);
    },
  );

  it("says only that the document is not confirmed when they cannot be had, and stays as it is while they are asked for again", async () => {
    const user = userEvent.setup();
    serveFields({ status: 503 });
    mountReview();
    await screen.findByText("Could not load the fields");
    const known = {
      inView: ["It is not confirmed yet, and no order is made."],
      folded: [READ],
    };
    expect(head()).toEqual(known);

    serveReview();
    const come = holdBack("fields");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("status", { name: "Loading the fields" });
    expect(head()).toEqual(known);
    come();
    await fieldList();
    expect(head().inView).toEqual([
      "Found 7 fields. 3 to check first.",
      "Nothing is confirmed yet, and no order is made.",
    ]);
  });

  it("keeps the line of the time on a confirmed document, and says the rest at once", async () => {
    serveConfirmed();
    const come = holdBack("fields");
    mountReview({ status: "CONFIRMED" });
    const [, , ...rest] = linesOf(
      await screen.findByRole("heading", { name: "Confirmed" }),
    );
    expect(linesOf(screen.getByRole("heading", { name: "Confirmed" }))).toEqual(
      ["Confirmed", "a grey block", ...rest],
    );
    expect(rest[0]).toBe("No order has been made from it yet.");
    come();
    const title = await screen.findByRole("heading", {
      name: "Confirmed by you",
    });
    const [, when, ...after] = linesOf(title);
    expect(when).toMatch(/^16 Dec 2026, 1:31\spm$/);
    expect(after).toEqual(rest);
  });

  it("brings the list together with who gets paid, which stands above it", async () => {
    serveReview({ classification: PI });
    servePayee(payeeView());
    serveVendors();
    const come = holdBack("payee");
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    // The fields are here: the top says so.
    await screen.findByText(/^Found 7 fields\./);
    const wait = screen.getByRole("status", { name: "Loading the fields" });
    expect(screen.queryByRole("group", { name: "Fields found" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Who gets paid" })).toBeNull();
    come();
    await fieldList();
    expect(wait).not.toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "The vendor that gets paid" }),
    ).toBeVisible();
  });

  it("brings the text that a model read from a picture with them, not before", async () => {
    serveFields({
      view: fieldsView({
        classification: PI,
        modelRead: {
          model: "a-synthetic-model",
          promptVersion: "read-page/1",
          linesLeftOut: 0,
          lines: [],
        },
      }),
    });
    servePayee(payeeView());
    serveVendors();
    const come = holdBack("payee");
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await screen.findByText(/^Found 6 fields\./);
    const banner = "Read by AI, not from a text layer";
    expect(screen.queryByText(banner)).toBeNull();
    come();
    await fieldList();
    expect(screen.getByText(banner)).toBeVisible();
  });
});

describe("what stands under the pages of a stored document", () => {
  it("has a line for each sheet of a spreadsheet before their sizes are here", async () => {
    servePages([{}, {}, {}]);
    const come = holdBack("pages");
    render(
      <QueryClientProvider client={createQueryClient()}>
        <SheetSummary documentId={STORED_ID} name="po.xlsx" sheets={3} />
      </QueryClientProvider>,
    );
    const wait = screen.getByRole("status", { name: "Loading the sheets" });
    expect(wait.querySelectorAll(A_BLOCK)).toHaveLength(3);
    come();
    expect(await screen.findAllByText(/^Sheet \d: 0 cells/)).toHaveLength(3);
    expect(wait).not.toBeInTheDocument();
  });

  it("offers the scripted review of a sample only when all above it has its place", async () => {
    serveReview();
    const come = holdBack("fields");
    signIn("SUPPORT");
    servePages([{}, {}]);
    const document = documentView({
      status: "NEEDS_REVIEW",
      counts: { pages: 2, segments: 2, characters: 100, hidden: 0 },
    }) as unknown as DocumentsRead200Data;
    render(
      <QueryClientProvider client={createQueryClient()}>
        <FieldsFound document={document} demo onDemo={() => undefined} />
      </QueryClientProvider>,
    );
    // Left out of sight by the shared rule for as long as a grey block stands before it.
    const offer = must(
      screen
        .getByRole("button", { name: "Open the demo review" })
        .closest(".dx-late"),
    );
    const above = must(offer.previousElementSibling);
    expect(above.querySelector(A_BLOCK)).not.toBeNull();
    come();
    await fieldList();
    expect(above.querySelector(A_BLOCK)).toBeNull();
  });
});
