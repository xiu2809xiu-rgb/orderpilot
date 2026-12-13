import type { DocumentValueKind } from "@orderpilot/shared";
import { plainText } from "./prompt-text.js";
import { readDate } from "./read-date.js";
import { readMoney, readQuantity } from "./read-number.js";
import { readOk, readProblem, type Reading } from "./reading.js";

const KNOWN_CURRENCIES: readonly string[] = [
  "USD",
  "SGD",
  "EUR",
  "GBP",
  "INR",
  "LKR",
  "BDT",
  "PKR",
  "NPR",
  "MVR",
  "AED",
  "VND",
  "IDR",
  "MYR",
  "THB",
  "PHP",
  "CNY",
  "JPY",
  "HKD",
  "AUD",
];

/** Other ways a currency is printed. "$" alone is not here: it is read, but flagged. */
const CURRENCY_NAMES: ReadonlyMap<string, string> = new Map([
  ["US$", "USD"],
  ["USD$", "USD"],
  ["US DOLLAR", "USD"],
  ["US DOLLARS", "USD"],
  ["U.S. DOLLAR", "USD"],
  ["U.S. DOLLARS", "USD"],
  ["S$", "SGD"],
  ["SGD$", "SGD"],
  ["SINGAPORE DOLLAR", "SGD"],
  ["SINGAPORE DOLLARS", "SGD"],
  ["\u20AC", "EUR"],
  ["EURO", "EUR"],
  ["EUROS", "EUR"],
  ["\u00A3", "GBP"],
  ["\u20B9", "INR"],
]);

function readCurrency(printed: string): Reading {
  const text = plainText(printed.normalize("NFKC")).toUpperCase();
  if (KNOWN_CURRENCIES.includes(text)) return readOk(text);
  const named = CURRENCY_NAMES.get(text);
  if (named !== undefined) return readOk(named);
  // Spectra's customers pay in many dollars: "$" alone is one of them, so it is a guess.
  if (text === "$") return readOk("USD", true);
  return readProblem("bad_format");
}

function readAddress(printed: string): Reading {
  const lines = printed
    .split("\n")
    .map(plainText)
    .filter((line) => line !== "")
    .map((line) => (line.endsWith(",") ? line.slice(0, -1).trimEnd() : line));
  return lines.length > 0
    ? readOk(lines.join(", "))
    : readProblem("bad_format");
}

/**
 * Turns the page's printed text into the value that is stored, by rule. The
 * value is always read from what the page prints, never from what a model
 * said, so a model that writes 123.450 against a printed 1,234.50 still gives
 * 1234.50.
 */
export class ValueNormaliser {
  read(kind: DocumentValueKind, printed: string): Reading {
    switch (kind) {
      case "text": {
        const text = plainText(printed);
        return text === "" ? readProblem("bad_format") : readOk(text);
      }
      case "address":
        return readAddress(printed);
      case "date":
        return readDate(printed);
      case "money":
        return readMoney(printed);
      case "quantity":
        return readQuantity(printed);
      case "currency":
        return readCurrency(printed);
    }
  }
}
