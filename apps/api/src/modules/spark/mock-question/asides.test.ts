import { describe, expect, it } from "vitest";
import {
  expectLeftOut,
  expectNone,
  expectSearches,
  wantedIn,
} from "../testing/spark-asked.contract.js";

const ofQuillon = { search: "Quillon", type: "SALES_INVOICE" } as const;
/** The same wish with something behind it, in front of it or around it: nothing is searched for it, and nothing is said of it. */
function expectSilent(questions: readonly string[]): void {
  for (const question of questions) {
    expectSearches([[question, ofQuillon]]);
    expect(wantedIn(question), question).toMatchObject({
      time: "none",
      leftOut: [],
    });
  }
}

describe("what somebody says around a wish", () => {
  it("is for what, and by when", () => {
    expectSilent(
      [
        "for the meeting",
        "for the meeting tomorrow",
        "for my report",
        "for the audit in March",
        "for customs",
        "for Finance",
        "for reference",
        "by noon",
        "by EOD",
        "before lunch",
        "before my 3pm call",
        "at 5pm",
      ].map((aside) => `I need the invoice from Quillon ${aside}`),
    );
    expectSilent(["For the meeting: the invoice from Quillon"]);
    // Behind a company in small letters it is the same.
    for (const name of ["quillon", "quillon trading"]) {
      for (const aside of ["for the meeting", "before noon"]) {
        const question = `I need the invoice from ${name} ${aside}`;
        expect(wantedIn(question), question).toEqual({
          searches: [
            {
              filters: { search: name, type: "SALES_INVOICE" },
              then: "list",
              guessed: true,
            },
          ],
          time: "none",
          leftOut: [],
        });
      }
    }
  });

  it("is why, and who asked", () => {
    expectSilent(
      [
        "because the customer called",
        "so that I can answer them",
        "since they are waiting",
        "in case they call",
        "when you can",
        "if you have it",
        "if possible",
        "if it is there",
        "as a PDF",
        "to send to the customer",
        "to compare the quantities",
        ", Priya asked for it",
        ", my boss is waiting",
        ", I lost it",
        "that my boss wants",
      ].map((why) => `Show me the invoice from Quillon ${why}`),
    );
    expectSilent([
      "My boss wants the invoice from Quillon",
      "My colleague would like to see the invoice from Quillon",
      "Priya needs the invoice from Quillon",
    ]);
  });

  it("is a condition all the same when it says which paper", () => {
    expectLeftOut([
      ["the invoice from Quillon for the last shipment", "last shipment"],
      ["the invoice from Quillon that still needs a stamp", "stamp"],
      ["the invoice from Quillon waiting for the bank", "waiting for the bank"],
      ["the invoice from Quillon for 24-inch monitors", "24-inch monitors"],
      ["invoices from Quillon, only if they are signed", "signed"],
      ["the invoice from Quillon if it is stamped", "stamped"],
    ]);
    expectSearches([
      [
        "the packing list for the amended PO 4500123",
        { search: "PO 4500123", type: "PACKING_LIST" },
      ],
      ["the invoice for our customer Quillon", ofQuillon],
      [
        "invoices from Quillon to check",
        { ...ofQuillon, state: "needs_review" },
      ],
    ]);
    // Which shipment that is, no upload tells.
    expectNone(["the packing list for the last shipment"]);
  });
});
