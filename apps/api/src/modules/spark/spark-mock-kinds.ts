import type { ClassifiedDocumentType } from "@orderpilot/shared";
import { singularOf } from "../../common/word-forms.js";
import { setOf, type Sentence } from "./spark-mock-words.js";

// The kinds of paper a question names, as the offline mock reads it.

/** The names of each kind, in the singular, the longer one first. The last six say only that papers are meant. */
const NAMES: readonly (readonly [string, ClassifiedDocumentType | null])[] = [
  ["purchase order", "CUSTOMER_PO"],
  ["po", "CUSTOMER_PO"],
  ["pos", "CUSTOMER_PO"],
  ["proforma invoice", "PROFORMA_INVOICE"],
  ["pro-forma invoice", "PROFORMA_INVOICE"],
  ["pro forma invoice", "PROFORMA_INVOICE"],
  ["proforma", "PROFORMA_INVOICE"],
  ["pro-forma", "PROFORMA_INVOICE"],
  ["pi", "PROFORMA_INVOICE"],
  ["pis", "PROFORMA_INVOICE"],
  ["commercial invoice", "SALES_INVOICE"],
  ["tax invoice", "SALES_INVOICE"],
  ["invoice", "SALES_INVOICE"],
  ["packing list", "PACKING_LIST"],
  ["packing slip", "PACKING_LIST"],
  ["pl", "PACKING_LIST"],
  ["pls", "PACKING_LIST"],
  ["air waybill", "AWB"],
  ["airway bill", "AWB"],
  ["airwaybill", "AWB"],
  ["waybill", "AWB"],
  ["awb", "AWB"],
  ["bill of lading", "BILL_OF_LADING"],
  ["bl", "BILL_OF_LADING"],
  ["bls", "BILL_OF_LADING"],
  ["bol", "BILL_OF_LADING"],
  ["document", null],
  ["upload", null],
  ["file", null],
  ["paper", null],
  ["scan", null],
  ["pdf", null],
];
const KINDS = NAMES.map(([name, type]) => ({ words: name.split(" "), type }));

export interface KindAt {
  readonly type: ClassifiedDocumentType | null;
  readonly at: number;
  readonly next: number;
  /** "Invoices", and not "the invoice". */
  readonly many: boolean;
}

/** "PO number" and "invoice date" are what stands on a paper. */
const A_LINE_OF_IT = setOf(
  "number numbers date total amount value currency terms type",
);

/** "Of type packing list": the word only says that a kind follows. */
const SAYS_KIND = setOf("type kind");

/** Plurals of three letters, which the rule for plurals leaves alone. */
const SEVERAL = setOf("pos pis pls bls");

export function kindsIn({ words, used }: Sentence): readonly KindAt[] {
  const kinds: KindAt[] = [];
  for (const [at, { low }] of words.entries()) {
    // "What have I uploaded?" names no paper and means them all.
    const before = words.slice(Math.max(0, at - 3), at);
    if (
      low === "uploaded" &&
      before.some((word) => word.low === "i" || word.low === "we")
    ) {
      kinds.push({ type: null, at, next: at + 1, many: true });
      continue;
    }
    const kind = KINDS.find((one) =>
      one.words.every(
        (word, place) =>
          !used.has(at + place) &&
          word === singularOf(words[at + place]?.low ?? ""),
      ),
    );
    if (kind === undefined) continue;
    const next = at + kind.words.length;
    const many = words
      .slice(at, next)
      .some(
        (word) => SEVERAL.has(word.low) || singularOf(word.low) !== word.low,
      );
    kinds.push({ type: kind.type, at, next, many });
    for (let place = at; place < next; place += 1) used.add(place);
  }
  for (const { type, at } of kinds) {
    if (type !== null && SAYS_KIND.has(words[at - 1]?.low ?? "")) {
      used.add(at - 1);
    }
  }
  // "The PO number on my last invoice" is a line of the invoice, and no PO.
  return kinds.filter(
    ({ next }) => used.has(next) || !A_LINE_OF_IT.has(words[next]?.low ?? ""),
  );
}

const JOINING = setOf("and or & the my our any a");

/**
 * The kind that is asked for. "The packing list for the PO" is a packing list,
 * and "the PO and the invoice" are two kinds, which no filter can hold.
 */
export function typeOf(
  { words }: Sentence,
  kinds: readonly KindAt[],
): ClassifiedDocumentType | undefined {
  const [first, second] = kinds.filter(({ type }) => type !== null);
  const two =
    first !== undefined &&
    second !== undefined &&
    first.type !== second.type &&
    words.slice(first.next, second.at).every(({ low }) => JOINING.has(low));
  return two ? undefined : (first?.type ?? undefined);
}
