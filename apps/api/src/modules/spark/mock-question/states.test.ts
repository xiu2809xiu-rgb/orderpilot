import { describe, expect, it } from "vitest";
import {
  askedIn,
  expectLeftOut,
  expectNone,
  expectSearches,
} from "../testing/spark-asked.contract.js";

const INVOICE = "SALES_INVOICE";
const PO = "CUSTOMER_PO";

describe("how it stands with a paper", () => {
  it("is what still waits for a check, what was confirmed, what failed and what is being read", () => {
    expectSearches([
      ["Which documents need checking?", { state: "needs_review" }],
      ["documents waiting for review", { state: "needs_review" }],
      [
        "Which invoices are not confirmed yet?",
        { type: INVOICE, state: "needs_review" },
      ],
      ["which PO havent confirm yet", { type: PO, state: "needs_review" }],
      ["my unconfirmed POs", { type: PO, state: "needs_review" }],
      [
        "Which invoices from December need checking?",
        {
          type: INVOICE,
          state: "needs_review",
          documentDateFrom: "2026-12-01",
          documentDateTo: "2026-12-31",
        },
      ],
      ["Which POs are confirmed?", { type: PO, state: "confirmed" }],
      ["Which of my uploads failed?", { state: "failed" }],
      ["did any of my files fail to read", { state: "failed" }],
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

  it("is said of the paper behind it, whoever or whatever was named before", () => {
    expectSearches([
      [
        "Show me Quillon's confirmed invoices",
        { search: "Quillon", type: INVOICE, state: "confirmed" },
      ],
      [
        "For PO 4500123 I need the unconfirmed invoice",
        { search: "PO 4500123", type: INVOICE, state: "needs_review" },
      ],
      [
        "Quillon's confirmed invoices and Barrow's unconfirmed POs",
        { search: "Quillon", type: INVOICE, state: "confirmed" },
        { search: "Barrow", type: PO, state: "needs_review" },
      ],
    ]);
  });

  it("is no filter where it is asked who checked a paper, or when", () => {
    const po = { search: "PO 4500123" } as const;
    const confirmed = {
      search: "Quillon",
      type: PO,
      state: "confirmed",
    } as const;
    expectSearches([
      ["Who confirmed PO 4500123?", po],
      ["When was PO 4500123 confirmed?", po],
      ["Show me PO 4500123. Who checked it?", po],
      // Here it says which one is meant.
      ["Who has the confirmed PO from Quillon?", confirmed],
      ["Who has the PO from Quillon that is confirmed?", confirmed],
      ["Who has Quillon's confirmed PO?", confirmed],
    ]);
    expectLeftOut([
      ["Who confirmed PO 4500123?", "Who confirmed"],
      ["When was PO 4500123 confirmed?", "When", "confirmed"],
      ["Show me PO 4500123. Who checked it?", "Who checked"],
    ]);
  });

  it("turns on the place of the word: 'need the confirmed' is not 'need to be confirmed'", () => {
    expectSearches([
      ["I need the confirmed POs", { type: PO, state: "confirmed" }],
      [
        "The POs need to be confirmed, show them to me",
        { type: PO, state: "needs_review" },
      ],
      ["I need to see the confirmed POs", { type: PO, state: "confirmed" }],
      [
        "Which POs still have to be checked?",
        { type: PO, state: "needs_review" },
      ],
      ["any POs left to confirm?", { type: PO, state: "needs_review" }],
      // What somebody checks is a reason to ask, and no state.
      ["I need to check my invoices", { type: INVOICE }],
      // To get the confirmed ones is not to get them confirmed.
      ["Get me the confirmed POs", { type: PO, state: "confirmed" }],
      [
        "Can I get the checked invoices?",
        { type: INVOICE, state: "confirmed" },
      ],
      ["Get confirmed POs", { type: PO, state: "confirmed" }],
      ["I need to get confirmed POs", { type: PO, state: "confirmed" }],
      ["There should be confirmed POs", { type: PO, state: "confirmed" }],
      ["Show me the to be confirmed POs", { type: PO, state: "needs_review" }],
      [
        "Did we get any confirmed POs from Quillon?",
        { search: "Quillon", type: PO, state: "confirmed" },
      ],
      [
        "Which POs still have to get confirmed?",
        { type: PO, state: "needs_review" },
      ],
      [
        "Which POs need to be properly checked?",
        { type: PO, state: "needs_review" },
      ],
      [
        "I need confirmed and unconfirmed POs",
        { type: PO, state: "confirmed" },
        { type: PO, state: "needs_review" },
      ],
      [
        "Show me confirmed, unconfirmed and failed POs",
        { type: PO, state: "confirmed" },
        { type: PO, state: "needs_review" },
        { type: PO, state: "failed" },
      ],
      [
        "I need Quillon's confirmed POs",
        { search: "Quillon", type: PO, state: "confirmed" },
      ],
      [
        "Did I upload the confirmed PO from Quillon?",
        { search: "Quillon", type: PO, state: "confirmed" },
      ],
      // "That needs checking" says which one, in a question with "did", too.
      [
        "Did I upload the PO from Quillon that needs checking?",
        { search: "Quillon", type: PO, state: "needs_review" },
      ],
      [
        "Is the PO from Quillon that is not confirmed here?",
        { search: "Quillon", type: PO, state: "needs_review" },
      ],
    ]);
  });

  it("is no filter where somebody wants it done, for 'need it confirmed' may mean either", () => {
    const ofQuillon = { search: "Quillon", type: PO } as const;
    expectLeftOut([
      ["I need the PO 4500123 confirmed", "confirmed"],
      ["I need the PO from Quillon confirmed", "confirmed"],
      ["We need the invoices from Quillon checked today", "checked today"],
      ["Can I get the PO 4500123 confirmed?", "confirmed"],
      ["I'd like the invoice 88020 checked", "checked"],
      ["I need my invoice from Quillon checked", "checked"],
      ["Show me the PO 4500123. I need it confirmed.", "confirmed"],
    ]);
    expectSearches([
      ["I need the PO from Quillon confirmed", ofQuillon],
      [
        "Show me the PO 4500123. I need it confirmed.",
        { search: "PO 4500123" },
      ],
      // These say which ones are meant.
      [
        "I need the POs from Quillon that are confirmed",
        { ...ofQuillon, state: "confirmed" },
      ],
      [
        "I need the POs from Quillon, confirmed",
        { ...ofQuillon, state: "confirmed" },
      ],
      [
        "I need to see the POs from Quillon confirmed by us",
        { ...ofQuillon, state: "confirmed" },
      ],
      ["which POs still need confirmed", { type: PO, state: "needs_review" }],
    ]);
    // With nothing else that tells which ones, the guide says how to confirm one.
    expectNone(["I need my POs confirmed", "I need my PO confirmed"]);
  });

  it("is either one where somebody says 'or not', and then no filter", () => {
    const ofQuillon = { search: "Quillon", type: INVOICE } as const;
    expectSearches([
      ["the invoices from Quillon, confirmed or not", ofQuillon],
      ["Show me the invoices from Quillon whether checked or not", ofQuillon],
    ]);
    expect(
      askedIn("Is the invoice from Quillon confirmed or not?"),
    ).toMatchObject({ filters: ofQuillon, then: "read-only-one" });
    expectLeftOut([
      ["the invoices from Quillon, confirmed or not"],
      ["Is the invoice from Quillon confirmed or not?"],
      ["Is there an invoice from Quillon or not?"],
      ["the invoices from Quillon, signed or not", "signed"],
    ]);
  });

  it("is named where the papers are still open, which may mean more than one thing", () => {
    expectLeftOut([
      ["Show me the open invoices from Quillon", "open"],
      ["Open POs from Quillon", "Open"],
      // Here it says what to do with them.
      ["Open the POs from Quillon"],
      ["open PO 4500123"],
    ]);
    expectNone(["Show me all open invoices", "open invoices"]);
  });

  it("is one search for each, when two are asked for", () => {
    expectSearches([
      [
        "which files are still processing and did any of them fail?",
        { state: "reading" },
        { state: "failed" },
      ],
    ]);
  });

  it("is only the PO's, where it stands straight before it", () => {
    expectSearches([
      [
        "the packing list for the confirmed PO 4500123",
        { search: "PO 4500123", type: "PACKING_LIST" },
      ],
    ]);
    expectLeftOut([
      ["the packing list for the confirmed PO 4500123", "confirmed"],
      // And no search tells which ones the AI has read.
      ["Which documents from Quillon have been read?", "read"],
    ]);
  });

  it("is the question itself when one paper is asked about, and then no filter", () => {
    expect(askedIn("Has PO 4500123 been confirmed?")).toMatchObject({
      filters: { search: "PO 4500123" },
      then: "read-only-one",
    });
    expect(askedIn("Is the invoice from Quillon confirmed?")).toMatchObject({
      filters: { search: "Quillon", type: INVOICE },
      then: "read-only-one",
    });
    expect(askedIn("The PO from Quillon, is it checked?")).toMatchObject({
      filters: { search: "Quillon", type: PO },
      then: "read-only-one",
    });
    // Several are asked for again.
    expect(askedIn("Are any invoices from Quillon confirmed?")).toMatchObject({
      filters: { search: "Quillon", type: INVOICE, state: "confirmed" },
      then: "list",
    });
    expect(
      askedIn("Have I got any invoices that are not confirmed?"),
    ).toMatchObject({
      filters: { type: INVOICE, state: "needs_review" },
      then: "list",
    });
  });

  it("is no filter either, when it is asked of each of two", () => {
    expectSearches([
      [
        "Are PO 4500123 and its packing list confirmed?",
        { search: "PO 4500123" },
        { search: "PO 4500123", type: "PACKING_LIST" },
      ],
      [
        "Show me PO 4500123 and its packing list. Are they confirmed?",
        { search: "PO 4500123" },
        { search: "PO 4500123", type: "PACKING_LIST" },
      ],
      [
        "Are PO 4500123 and PO 4500124 confirmed?",
        { search: "PO 4500123" },
        { search: "PO 4500124" },
      ],
      // Which of them it is chooses, and is said once for both.
      [
        "Which of PO 4500123 and PO 4500124 need checking?",
        { search: "PO 4500123", state: "needs_review" },
        { search: "PO 4500124", state: "needs_review" },
      ],
    ]);
  });
});

describe("a 'not' in a question", () => {
  it("is for the guide, unless it turns round a word of a check", () => {
    expectNone([
      "Which uploads are not from Quillon?",
      "documents without a PO number",
      "POs that have no invoice yet",
      "everything except invoices",
      "the PO from Quillon instead of the invoice",
      "documents other than invoices",
      "Everything besides the invoices from Quillon",
      "invoices that don't match their PO",
      "confirmed invoices only, not the ones I still need to check",
      "Why is the invoice from Quillon missing?",
    ]);
    expectSearches([
      ["Which documents no longer need checking?", { state: "confirmed" }],
      ["docs that aren't confirmed", { state: "needs_review" }],
    ]);
  });

  it("denies nothing where somebody only asks or complains that way", () => {
    const ofQuillon = { search: "Quillon", type: INVOICE } as const;
    expectSearches([
      ["Don't we have an invoice from Quillon?", ofQuillon],
      ["Didn't I upload an invoice from Quillon?", ofQuillon],
      ["Hasn't Quillon sent an invoice?", ofQuillon],
      ["I cannot find the invoice from Quillon", ofQuillon],
      ["Find the invoice from Quillon, not sure which one", ofQuillon],
      ["No, I need the invoice from Quillon", ofQuillon],
      ["Is there an invoice from Quillon or not?", ofQuillon],
      ["Show me the invoice from Quillon instead", ofQuillon],
      ["But I need the invoice from Quillon", ofQuillon],
      ["I uploaded the invoice from Quillon but can't find it", ofQuillon],
      ["I uploaded the invoice from Quillon but I cannot see it", ofQuillon],
    ]);
  });
});
