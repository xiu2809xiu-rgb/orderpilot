import type { CheckResult } from "@orderpilot/shared";

/**
 * Words that name money. Matched anywhere in the word and in any case, so
 * `mock.sample-price`, `unitCost` and "Amount due" are all caught: the cover
 * fails closed, and a word that merely looks like one costs a masked figure,
 * not a leaked price. "value" is left out on purpose: the sample quantity
 * check's tolerance label reads "(sample value)".
 */
const MONEY = /price|cost|amount/i;
/** A total is money unless the same text says what is totalled. */
const TOTAL = /total/i;
/** What is counted, not paid: a text that says one of these is about a quantity. */
const COUNTED =
  /\b(quantity|quantities|unit|units|carton|cartons|piece|pieces)\b/i;

function aboutMoney(text: string): boolean {
  return MONEY.test(text) || (TOTAL.test(text) && !COUNTED.test(text));
}

/**
 * Whether a check is about money, judged from what the check carries: its rule
 * id, its rule label, its tolerance label or one of its evidence places says
 * price, cost or amount, or says total without saying a quantity. Each text is
 * read on its own, so "Total quantity" stays visible for a warehouse while
 * "Invoice total against the PI" is covered.
 */
export function isPriceCheck(check: CheckResult): boolean {
  return [
    check.ruleId,
    check.ruleLabel,
    check.tolerance.label,
    ...check.evidence.map((place) => place.location),
  ].some(aboutMoney);
}

/** A figure with two decimals, as money prints: "5800.78", "5,800.78". */
const DECIMAL_FIGURE = /\d\.\d{2}(?!\d)/;
/**
 * A currency before a figure: "USD 5800", "SGD12", "$5,800", "S$ 120". The
 * codes are those of the countries the orders come from, with the usual trade
 * currencies, and not any three capitals: an item is called "SSD 1 TB" or
 * "NVR 32-Channel", and a warehouse must be able to read it.
 */
const CURRENCY_FIGURE =
  /(?:\b(?:USD|SGD|EUR|GBP|AED|INR|LKR|BDT|PKR|NPR|MVR|VND|IDR|MYR|CNY|JPY|HKD|AUD)|[$€£¥])\s?\d/;

/**
 * Whether a text a check carries prints a money figure, whatever the check
 * is about: a customer check's row can read "C-0022 · USD 5800.78". What is
 * counted prints whole in a check's texts ("62 units"), so a figure with two
 * decimals, or one after a currency, is read as money. It fails closed, as
 * the words above do: a weight printed as "12.50 kg" costs a masked figure,
 * not a price shown to a role that may not see it.
 */
export function printsMoney(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  return DECIMAL_FIGURE.test(text) || CURRENCY_FIGURE.test(text);
}
