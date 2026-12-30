// What a list's search box looks in. The rule is here, in one place, so that a
// column a person can see on a list is a column the search can find.
import type {
  MasterDataCustomer,
  MasterDataItem,
} from "./master-data-reader.js";

const REGION_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "India" from "IN", or the code itself when the runtime does not know it. */
export function countryNameOf(code: string): string {
  try {
    return REGION_NAMES.of(code) ?? code;
  } catch {
    // DisplayNames throws on a code that is not a region code at all.
    return code;
  }
}

/** What a search is looked for in: text it may be part of, and codes it must equal. */
export interface SearchFields {
  readonly text: readonly string[];
  /** Two-letter codes: "in" is inside half the names, so a code is only found whole. */
  readonly codes?: readonly string[];
}

/**
 * The rows that a search finds, in the order they came in. What was typed is
 * looked for in one piece first. Only when no row has that are its words looked
 * for one by one, so that "monitor HP" and "HP monitors" find an HP Monitor,
 * while a search that finds something finds no more than that. Because of that
 * step it takes the rows that the list's filters have left, and never all rows.
 */
export function found<Row>(
  rows: readonly Row[],
  search: string | undefined,
  fieldsOf: (row: Row) => SearchFields,
): readonly Row[] {
  const wanted = search?.trim().toLowerCase() ?? "";
  if (wanted === "") return rows;
  const whole = rows.filter((row) => hasInOnePiece(fieldsOf(row), wanted));
  const words = wordsTyped(wanted);
  // With no word in it, such as "--", a search would be found in every row.
  if (whole.length > 0 || words.length === 0) return whole;
  return rows.filter((row) => hasEveryWord(fieldsOf(row), words));
}

const isCode = (codes: readonly string[], wanted: string): boolean =>
  codes.some((code) => code.toLowerCase() === wanted);

const hasInOnePiece = (
  { text, codes = [] }: SearchFields,
  wanted: string,
): boolean =>
  text.join(" ").toLowerCase().includes(wanted) || isCode(codes, wanted);

/**
 * Whether each word stands where one of the row's own begins. In the middle of
 * one it does not count: a 24-inch monitor has "24", and the item I-0244 has not.
 */
function hasEveryWord(
  { text, codes = [] }: SearchFields,
  words: readonly string[],
): boolean {
  const own = fromEachWord(text.join(" ").toLowerCase());
  return words.every(
    (word) =>
      isCode(codes, word) ||
      own.some(
        (one) => one.startsWith(word) || one.startsWith(singularOf(word)),
      ),
  );
}

/** The words without the marks around them. A number such as I-0025 stays in one piece. */
const wordsTyped = (typed: string): readonly string[] =>
  typed
    .split(/\s+/)
    .map((word) =>
      word.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, ""),
    )
    .filter((word) => word !== "");

/** The text from each of its words on: "24-inch pro", "inch pro" and "pro". */
const fromEachWord = (text: string): readonly string[] =>
  [...text.matchAll(/(?<![\p{L}\p{M}\p{N}])[\p{L}\p{N}]/gu)].map((start) =>
    text.slice(start.index),
  );

/** Everyday plurals of this trade that the rules below leave alone. */
const KNOWN_PLURALS: ReadonlyMap<string, string> = new Map([
  ["mice", "mouse"],
  ["pcs", "pc"],
  ["tvs", "tv"],
]);

/** A shorter word that ends in "s", such as "GPS" or "UPS", is seldom a plural. */
const SHORTEST_PLURAL = 4;

/** "monitors" is a monitor, "switches" a switch and "batteries" a battery. */
function singularOf(word: string): string {
  const known = KNOWN_PLURALS.get(word);
  if (known !== undefined) return known;
  if (word.length < SHORTEST_PLURAL) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(?:ch|sh|s|x|z)es$/.test(word)) return word.slice(0, -2);
  return /[^s]s$/.test(word) ? word.slice(0, -1) : word;
}

/**
 * An item is found by its number, description and part number, and by its
 * vendor's number and name and the vendor's own number for it, because Vendor
 * is a column on the list.
 */
export function itemSearchFields(
  item: MasterDataItem,
  vendorName: string,
): SearchFields {
  return {
    text: [
      item.no,
      item.description,
      item.partNumber,
      item.vendorNo,
      vendorName,
      item.vendorItemNo,
    ],
  };
}

/**
 * A customer is found by number and name, and by its country's name or code,
 * because Country is a column and a filter on the list.
 */
export function customerSearchFields(
  customer: MasterDataCustomer,
): SearchFields {
  return {
    text: [
      customer.no,
      customer.name,
      countryNameOf(customer.countryRegionCode),
    ],
    codes: [customer.countryRegionCode],
  };
}

/** A vendor is found by number and name. */
export function vendorSearchFields(vendor: {
  no: string;
  name: string;
}): SearchFields {
  return { text: [vendor.no, vendor.name] };
}
