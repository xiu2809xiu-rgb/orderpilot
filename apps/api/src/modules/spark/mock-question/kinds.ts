import type { ClassifiedDocumentType } from "@orderpilot/shared";
import { singularOf } from "../../../common/word-forms.js";
import { lowAt, setOf, use, type Sentence } from "./words.js";

// The kinds of paper a question names, as the offline mock reads it.

/** The names of each kind, in the singular, the longer one first. The last eight say only that papers are meant. */
const NAMES: readonly (readonly [string, ClassifiedDocumentType | null])[] = [
  ["customer purchase order", "CUSTOMER_PO"],
  ["customer po", "CUSTOMER_PO"],
  ["customer pos", "CUSTOMER_PO"],
  ["purchase order", "CUSTOMER_PO"],
  ["po", "CUSTOMER_PO"],
  ["pos", "CUSTOMER_PO"],
  ["proforma invoice", "PROFORMA_INVOICE"],
  ["pro-forma invoice", "PROFORMA_INVOICE"],
  ["pro forma invoice", "PROFORMA_INVOICE"],
  ["performa invoice", "PROFORMA_INVOICE"],
  ["proforma", "PROFORMA_INVOICE"],
  ["pro-forma", "PROFORMA_INVOICE"],
  ["pro forma", "PROFORMA_INVOICE"],
  ["performa", "PROFORMA_INVOICE"],
  ["pi", "PROFORMA_INVOICE"],
  ["pis", "PROFORMA_INVOICE"],
  ["commercial invoice", "SALES_INVOICE"],
  ["sales invoice", "SALES_INVOICE"],
  ["tax invoice", "SALES_INVOICE"],
  ["invoice", "SALES_INVOICE"],
  ["inv", "SALES_INVOICE"],
  ["packing list", "PACKING_LIST"],
  ["packing slip", "PACKING_LIST"],
  ["pack list", "PACKING_LIST"],
  ["pl", "PACKING_LIST"],
  ["pls", "PACKING_LIST"],
  ["air waybill", "AWB"],
  ["airway bill", "AWB"],
  ["waybill", "AWB"],
  ["awb", "AWB"],
  ["bill of lading", "BILL_OF_LADING"],
  ["bl", "BILL_OF_LADING"],
  ["bls", "BILL_OF_LADING"],
  ["bol", "BILL_OF_LADING"],
  ["document", null],
  ["doc", null],
  ["upload", null],
  ["file", null],
  ["paper", null],
  ["paperwork", null],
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
  /** "Anything from Quillon" is papers, and "anything" alone is not. */
  readonly vague?: true;
}
const VAGUE = setOf("anything everything something");

/** "PO number" and "invoice date" are what stands on a paper. */
const A_LINE_OF_IT = setOf(
  "number numbers date total amount value currency terms type",
);

/** "Of type packing list": the word only says that a kind follows. */
const SAYS_KIND = setOf("type kind");

/** Plurals of three letters, which the rule for plurals leaves alone, and "all the paperwork". */
const SEVERAL = setOf("pos pis pls bls paperwork");

/** "Pls send me the PO" says please, and "my pls" and "PLs" are packing lists. */
const MAY_COME_BEFORE_PLS = setOf(
  "the my our all any some these those which what",
);
function saysPlease(sentence: Sentence, at: number): boolean {
  const word = sentence.words[at];
  return (
    word?.low === "pls" &&
    !word.typed.startsWith("PL") &&
    !MAY_COME_BEFORE_PLS.has(lowAt(sentence, at - 1))
  );
}

/** "What have I uploaded?" names no paper and means them all. */
function saysUploaded(sentence: Sentence, at: number): boolean {
  const before = [at - 1, at - 2, at - 3].map((one) => lowAt(sentence, one));
  return (
    lowAt(sentence, at) === "uploaded" &&
    (before.includes("i") || before.includes("we"))
  );
}

/** "Is my last upload an invoice?" and "is it a PO?" ask what a paper is, and its row says so. */
function asksWhatItIs(
  sentence: Sentence,
  at: number,
  kinds: readonly KindAt[],
): boolean {
  if (!/^an?$/.test(lowAt(sentence, at - 1))) return false;
  let start = at - 1;
  while (start > 0 && sentence.words[start - 1]?.ends !== true) start -= 1;
  const isNamed =
    kinds.some((one) => one.at > start) ||
    /^(?:it|this|that)$/.test(lowAt(sentence, start + 1));
  return isNamed && /^(?:is|was)$/.test(lowAt(sentence, start));
}

/** Behind one of these "upload" is what somebody does. */
const UPLOADS_IT = setOf(
  "i we you he she they to anyone anybody someone somebody",
);

/** "What do we have from Quillon?" and "What did Quillon send us?" ask for papers without the word. */
const asksWhatCame = ({ words }: Sentence): boolean =>
  words[0]?.low === "what" &&
  words.some(({ low }) => /^(?:from|send|sent)$/.test(low));

export function kindsIn(sentence: Sentence): readonly KindAt[] {
  const { words, used } = sentence;
  const kinds: KindAt[] = [];
  for (const [at, { low }] of words.entries()) {
    // "The invoice or something like that" asks for the invoice.
    if (
      VAGUE.has(low) &&
      kinds.length > 0 &&
      lowAt(sentence, at - 1) === "or"
    ) {
      use(sentence, at);
      continue;
    }
    if (saysUploaded(sentence, at) || VAGUE.has(low)) {
      const vague = VAGUE.has(low) ? { vague: true as const } : {};
      kinds.push({ type: null, at, next: at + 1, many: true, ...vague });
      use(sentence, at);
      continue;
    }
    const kind = KINDS.find((one) =>
      one.words.every(
        (word, place) =>
          !used.has(at + place) &&
          word === singularOf(lowAt(sentence, at + place)),
      ),
    );
    if (kind === undefined || saysPlease(sentence, at)) continue;
    const next = at + kind.words.length;
    if (asksWhatItIs(sentence, at, kinds)) {
      use(sentence, at, next);
      continue;
    }
    const many = words
      .slice(at, next)
      .some(({ low }) => SEVERAL.has(low) || singularOf(low) !== low);
    kinds.push({ type: kind.type, at, next, many });
    use(sentence, at, next);
    if (SAYS_KIND.has(lowAt(sentence, at - 1))) use(sentence, at - 1);
  }
  if (kinds.length === 0 && asksWhatCame(sentence)) {
    return [{ type: null, at: 0, next: 1, many: true, vague: true }];
  }
  // "Did I upload the packing list?" names one paper, and "what did I upload?" them all.
  const papers = kinds.filter(
    ({ at }) =>
      lowAt(sentence, at) !== "upload" ||
      !UPLOADS_IT.has(lowAt(sentence, at - 1)),
  );
  // "The PO number on my last invoice" is a line of the invoice, and no PO.
  return (papers.length > 0 ? papers : kinds).filter(
    ({ next }) => used.has(next) || !A_LINE_OF_IT.has(lowAt(sentence, next)),
  );
}
