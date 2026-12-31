import { describe, expect, it } from "vitest";
import { DraftContentGuard } from "./draft-content-guard.js";

const guard = new DraftContentGuard();

describe("DraftContentGuard", () => {
  it("passes an ordinary message with a quantity and a date, from a person and from the AI", () => {
    const body =
      "Hello,\n\nYour order SO-20261225-0001 (PO PO-1234) has 12 x HP Monitor 27 inch, expected to ship on 2026-12-30.\n\nKind regards,\nSpectra Innovations";
    expect(guard.check(body, "PERSON")).toBeNull();
    expect(guard.check(body, "AI")).toBeNull();
  });

  it("passes a product name in capitals that is not a bank number", () => {
    expect(guard.check("2 x LG27 MONITOR STAND BLACK", "AI")).toBeNull();
  });

  it("refuses an IBAN, compact or in groups, for a person's text and the AI's", () => {
    for (const text of [
      "Please pay GB82WEST12345698765432 today",
      "Please pay GB82 WEST 1234 5698 7654 32 today",
      "pay de89 3704 0044 0532 0130 00",
    ]) {
      expect(guard.check(text, "PERSON"), text).toBe("bank-detail");
      expect(guard.check(text, "AI"), text).toBe("bank-detail");
    }
  });

  it("refuses a long digit run near the word bank or account, and not far from one", () => {
    expect(guard.check("Our bank number is 123456789012", "PERSON")).toBe(
      "bank-detail",
    );
    expect(guard.check("Account: 1234 5678 9012", "PERSON")).toBe(
      "bank-detail",
    );
    expect(guard.check("Send it to 123-456-789 (bank)", "PERSON")).toBe(
      "bank-detail",
    );
    expect(guard.check("Your reference is 123456789012", "PERSON")).toBeNull();
    expect(
      guard.check(`bank ${"x".repeat(100)} 123456789012`, "PERSON"),
    ).toBeNull();
    expect(guard.check("bank 12345678", "PERSON")).toBeNull();
  });

  it("refuses a link in the AI's text, and lets a person write one", () => {
    for (const text of [
      "See http://example.com/pay",
      "See HTTPS://x.test",
      "Go to www.example.com",
      "ftp://x.test/file",
      "mailto://x",
    ]) {
      expect(guard.check(text, "AI"), text).toBe("link");
      expect(guard.check(text, "PERSON"), text).toBeNull();
    }
  });

  it("refuses an amount in the AI's text, and lets a person write one", () => {
    for (const text of [
      "The total is USD 1,200.00",
      "The total is USD1200",
      "It costs $5",
      "That is S$ 40 each",
      "€12",
      "about 1,200.50 SGD",
      "12 usd",
    ]) {
      expect(guard.check(text, "AI"), text).toBe("amount");
      expect(guard.check(text, "PERSON"), text).toBeNull();
    }
  });

  it("refuses an amount in the currency of each market Spectra sells to, by code and by word, before or after the figure", () => {
    const codes = [
      "myr",
      "idr",
      "vnd",
      "lkr",
      "bdt",
      "pkr",
      "npr",
      "mvr",
      "usd",
      "sgd",
      "inr",
      "aed",
      "eur",
      "gbp",
    ];
    const words = [
      "dollar",
      "dollars",
      "rupee",
      "rupees",
      "dirham",
      "dirhams",
      "dong",
      "rupiah",
      "ringgit",
      "taka",
    ];
    for (const code of codes) {
      for (const text of [
        `The total is ${code.toUpperCase()} 1,200`,
        `about 1,200 ${code}`,
      ]) {
        expect(guard.check(text, "AI"), text).toBe("amount");
        expect(guard.check(text, "PERSON"), text).toBeNull();
      }
    }
    for (const word of words) {
      for (const text of [`It costs 1,200 ${word}`, `${word} 1200 in all`]) {
        expect(guard.check(text, "AI"), text).toBe("amount");
      }
    }
  });

  it("does not take a count, an order number or a unit for money", () => {
    for (const text of [
      "We packed 2 cartons.",
      "Your order SO-20261106-0001 is ready.",
      "10 units of item I-0001 are on the way.",
      "Delivery in 5 days, 3 pallets.",
    ]) {
      expect(guard.check(text, "AI"), text).toBeNull();
    }
  });

  it("does not take a plain quantity for an amount", () => {
    expect(guard.check("12 pieces, 1,200 units, 3 pallets", "AI")).toBeNull();
  });

  it("refuses an amount written with a mark between the currency and the figure, or with a word a model may use", () => {
    for (const text of [
      "It costs Rs. 1250",
      "It costs Rs 1,250",
      "It costs Rs.1250",
      "It costs 1250/- rupees",
      "It costs 1250 Rs",
      "Total USD: 1250",
      "Total USD  1250",
      "It costs 1250 euros",
      "It costs 1250 pounds",
      "It costs 1250 US dollars",
      "It costs \u00a51250",
    ]) {
      expect(guard.check(text, "AI"), text).toBe("amount");
    }
  });

  describe("beside the numbers and names of the order itself", () => {
    const own = [
      "SO-20261225-0001",
      "PO-9988776655",
      "Acer Swift Go 14",
      "USB to RS-232 adapter",
    ];
    const line = "PO-9988776655 (SO-20261225-0001): 2 x Acer Swift Go 14";

    it("takes a name for a name, which without them would be a bank word or a currency", () => {
      expect(guard.check(line, "PERSON", own)).toBeNull();
      expect(guard.check(line, "PERSON")).toBe("bank-detail");
      const adapter = "2 x USB to RS-232 adapter";
      expect(guard.check(adapter, "AI", own)).toBeNull();
      expect(guard.check(adapter, "AI")).toBe("amount");
    });

    it("still refuses what somebody wrote around them", () => {
      for (const [text, reason] of [
        [`${line}. Our bank number is 123456789012.`, "bank-detail"],
        [`${line}. Pay GB82 WEST 1234 5698 7654 32.`, "bank-detail"],
        [`${line} for USD 1,200.`, "amount"],
      ] as const) {
        expect(guard.check(text, "AI", own), text).toBe(reason);
      }
    });

    it("still refuses a link that one of them holds", () => {
      const cable = "Cable www.example.com";
      expect(guard.check(`2 x ${cable}`, "AI", [cable])).toBe("link");
    });

    it("still refuses a name that carries a bank detail itself", () => {
      for (const name of [
        "Pay to bank account 123456789012",
        "GB82WEST12345698765432",
      ]) {
        expect(guard.check(`2 x ${name}`, "PERSON", [name]), name).toBe(
          "bank-detail",
        );
      }
    });

    it("takes a PO number of digits alone for what it is, when it is a long one", () => {
      const text = "2 x Acer Swift Go 14 on your order 450012345678";
      expect(guard.check(text, "PERSON", ["450012345678"])).toBeNull();
      expect(guard.check(text, "PERSON")).toBe("bank-detail");
    });

    it("does not let a short PO number break up an account number", () => {
      const text = "Our bank account is 1234 5678 9012";
      expect(guard.check(text, "PERSON", ["5678"])).toBe("bank-detail");
    });
  });

  it("does not take a word that ends in a currency code for money", () => {
    for (const text of [
      "Amateur 5 stars",
      "Chauffeur 2 will collect",
      "Open 24 hours 5 days a week",
      "Mrs 3 Lee will sign",
    ]) {
      expect(guard.check(text, "AI"), text).toBeNull();
    }
  });
});
