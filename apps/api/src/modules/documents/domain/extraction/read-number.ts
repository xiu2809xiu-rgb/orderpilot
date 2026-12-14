import { addDecimal, isDecimalString } from "@orderpilot/shared";
import { spacedText } from "./prompt-text.js";
import { readOk, readProblem, type Reading } from "./reading.js";

// Amounts and quantities as printed in Western, Indian and European ways. A
// number that reads two ways (1,234) is left for a person: guessing wrong
// changes a price by a factor of a thousand.

const SIGNS = /^[-\u2212]/;
const AMOUNT_BODY = /^[\d ,.]+$/;
const QUANTITY_UNIT =
  /\p{White_Space}*(?:pcs|pc|pce|units|unit|ea|each|nos|no|sets|set|boxes|box|ctns|ctn|cartons|pairs|pair)\.?$/iu;
const MAX_WHOLE_DIGITS = 15;
const MAX_DECIMALS = 4;

/** Longest first, so "US$" is not read as "$" with "US" left over. */
const MARKS = [
  "hk$",
  "sg$",
  "us$",
  "rs.",
  "usd",
  "sgd",
  "eur",
  "gbp",
  "inr",
  "lkr",
  "bdt",
  "pkr",
  "npr",
  "mvr",
  "aed",
  "vnd",
  "idr",
  "myr",
  "thb",
  "php",
  "cny",
  "jpy",
  "hkd",
  "aud",
  "s$",
  "a$",
  "rs",
  "rp",
  "rm",
  "tk",
  "$",
  "\u20AC",
  "\u00A3",
  "\u00A5",
  "\u20B9",
  "\u20AB",
  "\u09F3",
] as const;

type Mode = "money" | "quantity";

interface Digits {
  readonly negative: boolean;
  readonly whole: string;
  readonly fraction: string;
}

type Parsed =
  | { readonly ok: true; readonly digits: Digits }
  | { readonly ok: false; readonly problem: "number_ambiguous" | "bad_format" };

const bad: Parsed = { ok: false, problem: "bad_format" };
const ambiguous: Parsed = { ok: false, problem: "number_ambiguous" };

const allDigits = (text: string): boolean => /^\d+$/.test(text);

/** Western grouping (1 to 3, then 3s) or Indian (1 or 2, then 2s, then a last 3). */
function validGrouping(groups: readonly string[]): boolean {
  if (groups.length === 1) return allDigits(groups[0] ?? "");
  if (!groups.every(allDigits)) return false;
  const first = groups[0]?.length ?? 0;
  const rest = groups.slice(1);
  const western = first >= 1 && first <= 3 && rest.every((g) => g.length === 3);
  const middle = rest.slice(0, -1);
  const indian =
    first >= 1 &&
    first <= 2 &&
    middle.every((g) => g.length === 2) &&
    rest[rest.length - 1]?.length === 3;
  return western || indian;
}

/** Takes the marks and the sign off an amount, or null when more than one of either is there. */
function stripped(
  text: string,
  marks: boolean,
): { body: string; negative: boolean } | null {
  let body = spacedText(text.normalize("NFKC"));
  let negative = false;
  let marked = !marks;
  for (let again = true; again;) {
    again = false;
    const lower = body.toLowerCase();
    if (body.startsWith("(") && body.endsWith(")")) {
      if (negative) return null;
      negative = true;
      body = body.slice(1, -1).trim();
      again = true;
    } else if (SIGNS.test(body)) {
      if (negative) return null;
      negative = true;
      body = body.slice(1).trim();
      again = true;
    } else if (!marked) {
      const lead = MARKS.find((mark) => lower.startsWith(mark));
      const trail = MARKS.find((mark) => lower.endsWith(mark));
      marked = true;
      if (lead !== undefined) {
        body = body.slice(lead.length).trim();
        again = true;
      } else if (trail !== undefined) {
        body = body.slice(0, body.length - trail.length).trim();
        again = true;
      }
    }
  }
  return { body, negative };
}

/** Spaces group the digits, so a comma or dot can only be the decimal separator. */
function splitSpaced(body: string): { whole: string; fraction: string } | null {
  const parts = body.split(" ");
  const point = /^(\d{3})(?:[.,](\d+))?$/.exec(parts[parts.length - 1] ?? "");
  const head = parts.slice(0, -1);
  if (point?.[1] === undefined || !validGrouping([...head, point[1]])) {
    return null;
  }
  return { whole: [...head, point[1]].join(""), fraction: point[2] ?? "" };
}

/** The whole part, the fraction and the grouping check, for a body of digits, spaces, commas and dots. */
function digitsOf(body: string, negative: boolean, mode: Mode): Parsed {
  if (!AMOUNT_BODY.test(body) || !/\d/.test(body)) return bad;
  const commas = body.split(",").length - 1;
  const dots = body.split(".").length - 1;
  const split = body.includes(" ")
    ? (splitSpaced(body) ?? bad)
    : splitSeparators(body, commas, dots, mode);
  if (!("whole" in split)) return split;
  const { whole, fraction } = split;
  if (whole.length > MAX_WHOLE_DIGITS || fraction.length > MAX_DECIMALS) {
    return bad;
  }
  return { ok: true, digits: { negative, whole, fraction } };
}

function splitSeparators(
  body: string,
  commas: number,
  dots: number,
  mode: Mode,
): { whole: string; fraction: string } | Parsed {
  if (commas === 0 && dots === 0) return { whole: body, fraction: "" };
  if (commas > 0 && dots > 0) {
    // The last separator is the decimal one, when it occurs once.
    const decimal = body.lastIndexOf(",") > body.lastIndexOf(".") ? "," : ".";
    const grouping = decimal === "," ? "." : ",";
    const parts = body.split(decimal);
    const [head, tail] = parts;
    if (parts.length !== 2 || head === undefined || tail === undefined)
      return bad;
    if (!allDigits(tail) || !validGrouping(head.split(grouping))) return bad;
    return { whole: head.split(grouping).join(""), fraction: tail };
  }
  const separator = commas > 0 ? "," : ".";
  const parts = body.split(separator);
  if (parts.length > 2) {
    return validGrouping(parts) ? { whole: parts.join(""), fraction: "" } : bad;
  }
  const [head = "", tail = ""] = parts;
  if (!allDigits(tail) || (head !== "" && !allDigits(head))) return bad;
  if (tail.length === 3) {
    const leadingZero = head === "" || head === "0";
    if (leadingZero) return { whole: head, fraction: tail };
    if (mode === "money" || tail === "000") return ambiguous;
    return validGrouping([head, tail])
      ? { whole: head + tail, fraction: "" }
      : bad;
  }
  return { whole: head, fraction: tail };
}

/** An amount as a decimal string with at least two decimals: "7149.60". */
export function readMoney(printed: string): Reading {
  const parts = stripped(printed, true);
  if (parts === null) return readProblem("bad_format");
  const parsed = digitsOf(parts.body, parts.negative, "money");
  if (!parsed.ok) return readProblem(parsed.problem);
  const { negative, whole, fraction } = parsed.digits;
  const text = `${negative ? "-" : ""}${whole === "" ? "0" : whole}${fraction === "" ? "" : `.${fraction}`}`;
  return isDecimalString(text)
    ? readOk(addDecimal(text, "0"))
    : readProblem("bad_format");
}

/** A quantity as a whole number above zero: "1200". A unit word at the end is dropped. */
export function readQuantity(printed: string): Reading {
  const text = spacedText(printed.normalize("NFKC")).replace(QUANTITY_UNIT, "");
  const parts = stripped(text, false);
  if (parts === null || parts.negative) return readProblem("bad_format");
  const parsed = digitsOf(parts.body, false, "quantity");
  if (!parsed.ok) return readProblem(parsed.problem);
  const { whole, fraction } = parsed.digits;
  if (fraction !== "" && /[1-9]/.test(fraction))
    return readProblem("bad_format");
  const count = BigInt(whole === "" ? "0" : whole);
  return count > 0n ? readOk(count.toString()) : readProblem("bad_format");
}
