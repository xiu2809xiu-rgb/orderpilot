import { describe, expect, it } from "vitest";
import { meantBy } from "./spelling.js";

describe("a word as it is meant", () => {
  const expectMeant = (table: readonly (readonly [string, string])[]): void => {
    for (const [typed, meant] of table)
      expect(meantBy(typed), typed).toBe(meant);
  };

  it("is spelt out when it was typed short", () => {
    expectMeant([
      ["u", "you"],
      ["hv", "have"],
      ["frm", "from"],
      ["w", "with"],
      ["whats", "what"],
      ["teh", "the"],
      ["+", "and"],
      ["/", "or"],
    ]);
  });

  it("gets back the mark that it has lost, where it is a 'not'", () => {
    expectMeant([
      ["cant", "can't"],
      ["didnt", "didn't"],
      ["havent", "haven't"],
      ["want", "want"],
      ["count", "count"],
    ]);
  });

  it("is a word of the trade with one slip: two letters swapped, one missing or one too many", () => {
    expectMeant([
      ["invocie", "invoice"],
      ["invocies", "invoices"],
      ["docment", "document"],
      ["docuemnts", "documents"],
      ["confrimed", "confirmed"],
      ["confirrmed", "confirmed"],
      ["pakcing", "packing"],
      ["decemebr", "december"],
      ["septmber", "september"],
    ]);
  });

  it("is left as it is when it is a word of its own, is short, or has more than one slip", () => {
    for (const word of [
      "invoiced",
      "confirms",
      "uploads",
      "parking",
      "quillon",
      "ivnocie",
      "pso",
      "4500123",
    ]) {
      expect(meantBy(word), word).toBe(word);
    }
  });
});
