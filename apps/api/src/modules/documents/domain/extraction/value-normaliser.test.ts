import { describe, expect, it } from "vitest";
import { ValueNormaliser } from "./value-normaliser.js";

const normaliser = new ValueNormaliser();
const value = (
  kind: Parameters<ValueNormaliser["read"]>[0],
  printed: string,
) => {
  const reading = normaliser.read(kind, printed);
  return reading.ok ? reading.value : reading.problem;
};

describe("the value normaliser", () => {
  it("joins text on one line and an address with commas, as the ground truth does", () => {
    expect(value("text", "TP-Link Wireless Access Point\nWi-Fi 6 Pro")).toBe(
      "TP-Link Wireless Access Point Wi-Fi 6 Pro",
    );
    expect(
      value("address", "Unit 4, 12 Synthetic Lane,\nTestport 10001\nFreedonia"),
    ).toBe("Unit 4, 12 Synthetic Lane, Testport 10001, Freedonia");
    expect(value("address", "A Road\n\n  B Town ,")).toBe("A Road, B Town");
    expect(value("address", "\n ")).toBe("bad_format");
    expect(value("text", "  ")).toBe("bad_format");
    // Nothing else changes: no case change and no label stripping.
    expect(value("text", "Net 30 DAYS")).toBe("Net 30 DAYS");
  });

  it("reads a currency code, a symbol and a name", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["USD", "USD"],
      ["usd", "USD"],
      ["sgd", "SGD"],
      ["US$", "USD"],
      ["USD$", "USD"],
      ["US Dollar", "USD"],
      ["U.S. DOLLARS", "USD"],
      ["S$", "SGD"],
      ["Singapore Dollars", "SGD"],
      ["\u20AC", "EUR"],
      ["euros", "EUR"],
      ["\u00A3", "GBP"],
      ["\u20B9", "INR"],
      ["  AED ", "AED"],
    ];
    for (const [printed, code] of cases) {
      expect(value("currency", printed), printed).toBe(code);
    }
    for (const printed of [
      "Rs",
      "\u00A5",
      "DOLLARS",
      "USD (US Dollars)",
      "Currency: USD",
      "ABC",
      "",
    ]) {
      expect(value("currency", printed), printed).toBe("bad_format");
    }
  });

  it("reads $ alone as USD, from a symbol", () => {
    expect(normaliser.read("currency", "$")).toEqual({
      ok: true,
      value: "USD",
      fromSymbol: true,
    });
    expect(normaliser.read("currency", "USD")).toMatchObject({
      fromSymbol: false,
    });
  });

  it("removes invisible characters and bidirectional marks from a value", () => {
    expect(value("text", "PO\u200B-ZZ\u202E-1\u00AD001")).toBe("PO-ZZ-1001");
    expect(value("text", "Net\u00A0\u00A030\u200Edays")).toBe("Net 30days");
    expect(value("money", "7,1\u200B49.60")).toBe("bad_format");
  });

  it("hands dates, amounts and quantities to their readers", () => {
    expect(value("date", "30 Oct 2026")).toBe("2026-10-30");
    expect(value("money", "7,149.60")).toBe("7149.60");
    expect(value("quantity", "10 pcs")).toBe("10");
  });
});
