import type { BankDetailKey } from "@orderpilot/shared";
import { PI_VOCABULARY } from "../extraction/pi-rule-words.js";
import { CURRENCY_CODES, LABEL_ROWS } from "../extraction/po-rule-words.js";
import { wordsOf } from "../extraction/po-rule-pieces.js";

// The words a payment box is read with (#633, ADR 0113). An entry is here
// because such papers from many companies use it, never because one demo file
// does. Labels are put together from their parts: whose account it is, which
// one, the word for an account and the word for a number. Every other word of a
// PI that names something is a caption: what stands after it is not the value of
// the label before it.

/**
 * What a label of the payment box names: a bank detail, the payee, who the
 * paper is made out to, or a bank between the two that is paid through. Null
 * for a caption.
 */
export type BoxTarget = BankDetailKey | "payee" | "madeOutTo" | "otherBank";

/** Where the words of a label are one. All of them are before a colon, and as the whole piece. */
export type LabelPlace =
  /** Anywhere: "Account No." says enough. */
  | "anywhere"
  /** Before a number, or at the end of a few words: "A/C 0000 0000 0001", "Demo Bank A/C". */
  | "number"
  /** Nowhere else: "payment to" stands in many a sentence. */
  | "colon"
  /** Nowhere else, and only at the start of a piece: "To:" heads an address, and "send a copy to:" does not. */
  | "start"
  /** At the start of a piece, with or without a colon: "M/s. Demo Buyer Ltd". */
  | "opening"
  /** Right after the label of a name: "Account name / no.", "Account name and number". */
  | "joined";

export interface BoxLabel {
  readonly words: readonly string[];
  readonly target: BoxTarget | null;
  readonly place: LabelPlace;
}

/** Every phrase with one part of each list, in their order. "" leaves a part out. */
const phrasesOf = (...parts: readonly (readonly string[])[]): string[] =>
  parts.reduce<string[]>(
    (starts, options) =>
      starts.flatMap((start) =>
        options.map((option) => `${start} ${option}`.trim()),
      ),
    [""],
  );

const CURRENCIES = [
  ...CURRENCY_CODES,
  ...["cad", "chf", "cnh", "krw", "nzd", "rmb", "twd"],
];

const ACCOUNT = ["account", "accounts", "acct", "a/c"];
const NUMBER = ["number", "no", "nos", "num", "#"];
/** Whose account it is, as long as it is the payee's. */
const PAYEES = [
  ...["", "our", "new", "company", "payee", "payee's"],
  ...["beneficiary", "beneficiary's"],
];
/** Which of the payee's accounts. */
const KIND = [
  ...["", "bank", "current", "savings", "business", "corporate"],
  ...[...CURRENCIES, "us$", "s$", "hk$"],
];
/** Whose account it is when it is not the payee's: the reader's own with the vendor, or a carrier's. */
export const OTHER_OWNERS: ReadonlySet<string> = new Set([
  ...["your", "customer", "buyer", "client", "applicant", "importer"],
  ...["consignee", "purchaser", "remitter", "payer", "courier", "freight"],
  ...["forwarder", "shipping", "dhl", "fedex", "tnt", "ups"],
]);

const SWIFT = [
  ...phrasesOf(
    ["", "bank", "beneficiary", "beneficiary's", "beneficiary bank"],
    ["swift", "bic", "swift bic", "bic swift", "s.w.i.f.t."],
    ["", "code", "no", "number", "address", "code no", "code number"],
  ),
  "bank identifier code",
];
const IBAN = phrasesOf(
  ["", "our", "beneficiary", "beneficiary's", ...CURRENCIES],
  ["iban", "international bank account"],
  ["", ...NUMBER, "code"],
);

const PAYEE = [
  ...phrasesOf(
    ["beneficiary", "beneficiary's", "payee", "payee's"],
    ["", "full", "legal", "registered"],
    ["", "name", "company", "company name"],
  ),
  // Without these, "bank account" would be read as the label of a number.
  ...phrasesOf(
    PAYEES,
    KIND,
    [...ACCOUNT, "acc"],
    ["name", "title", "holder", "holder name", "holder's name", "owner"],
  ),
  ...phrasesOf(
    ["name of", "name of the"],
    ["beneficiary", "payee", "account", "account holder", "a/c"],
  ),
  "pay to",
  "pay to the order of",
  "payable to",
  "in favour of",
  "in favor of",
  "remit to",
  "remit payment to",
  "remittance to",
];

/** The customer's own labels of a PO and a PI, and the ones a vendor's paper adds. "Company name" could be anybody's. */
const MADE_OUT_TO = phrasesOf(
  [
    ...LABEL_ROWS.filter(
      (row) => row.target === "customerName" || row.target === "billTo",
    )
      .flatMap((row) => row.labels)
      .filter((label) => !label.startsWith("company")),
    ...["buyer", "consignee", "importer"],
  ],
  ["", "name", "company", "company name", "party"],
);

/** A bank the money passes through. Its codes are not the payee's. */
const OTHER_BANK = phrasesOf(
  [
    ...["intermediary", "intermediate", "correspondent", "corresponding"],
    ...["agent", "cover"],
  ],
  ["bank", "bank name", "bank details"],
);

/** The headings of a box, and the words that stand around a bank's. */
const CAPTIONS = [
  ...phrasesOf(
    ["account", "bank", "beneficiary", "beneficiary bank", "payee", "payment"],
    ["details", "information"],
  ),
  ...phrasesOf(
    ["bank account", "beneficiary account"],
    ["details", "information"],
  ),
  "payment instructions",
  "remittance details",
  "remittance instructions",
  "wire instructions",
  "wire transfer details",
  "account manager",
  "account currency",
  "account opening bank",
  "account type",
  "account code",
  ...phrasesOf(
    ["beneficiary", "beneficiary's"],
    ["address", "bank", "bank name", "bank address"],
  ),
  "bank",
  "bank name",
  "name of bank",
  "bank address",
  "bank code",
  "branch",
  "branch name",
  "branch code",
  "branch address",
  "routing number",
  "aba",
  "aba number",
  "sort code",
  "ifsc",
  "ifsc code",
  "cnaps",
  "cnaps code",
  "currency",
  "address",
  "tel",
  "telephone",
  "phone",
  "fax",
  "email",
  "e-mail",
  "attn",
  "attention",
  "reference",
  "payment reference",
  "remarks",
  "from",
  ...PI_VOCABULARY.captions,
  ...PI_VOCABULARY.labelRows.flatMap((row) => row.labels),
];

const labelsFor = (
  phrases: readonly string[],
  target: BoxTarget | null,
  place: LabelPlace = "anywhere",
): BoxLabel[] =>
  phrases.map((phrase) => ({
    words: wordsOf(phrase).map((word) => word.w),
    target,
    place,
  }));

/** Of two labels with the same words the first one counts, so a word that names a detail is never a caption. */
export const BOX_LABELS: readonly BoxLabel[] = [
  ...labelsFor(PAYEE, "payee"),
  ...labelsFor(
    phrasesOf(PAYEES, KIND, [...ACCOUNT, "acc", "ac"], NUMBER),
    "bankAccountNo",
  ),
  ...labelsFor(
    phrasesOf(
      ["", "bank"],
      ACCOUNT,
      NUMBER,
      ["of", "of the"],
      ["beneficiary", "payee"],
    ),
    "bankAccountNo",
  ),
  ...labelsFor(phrasesOf(PAYEES, KIND, ACCOUNT), "bankAccountNo", "number"),
  ...labelsFor(NUMBER, "bankAccountNo", "joined"),
  ...labelsFor(SWIFT, "swiftCode"),
  ...labelsFor(IBAN, "iban"),
  ...labelsFor(MADE_OUT_TO, "madeOutTo"),
  ...labelsFor(OTHER_BANK, "otherBank"),
  ...labelsFor(["payment to", "transfer to"], "payee", "colon"),
  ...labelsFor(["messrs", "m/s"], "madeOutTo", "opening"),
  ...labelsFor(["to"], "madeOutTo", "start"),
  ...labelsFor(CAPTIONS, null),
];

/** Printed beside an account number, and no part of it. */
export const ACCOUNT_CURRENCIES: ReadonlySet<string> = new Set(
  CURRENCIES.map((code) => code.toUpperCase()),
);

/**
 * Words with the shape of a SWIFT code, down to a country's letters in the
 * fifth and sixth place: what a paper prints where its code should stand, and
 * the places and banks that stand near one.
 */
export const NOT_SWIFT_CODES: ReadonlySet<string> = new Set([
  "ACCEPTED",
  "ADVISING",
  "ATTACHED",
  "BARCLAYS",
  "COMMERCE",
  "DEUTSCHE",
  "DOCUMENT",
  "DONGGUAN",
  "EMIRATES",
  "HANGSENG",
  "INSTRUCTION",
  "MESSAGES",
  "OVERSEAS",
  "PAKISTAN",
  "PROVIDED",
  "REQUIRED",
  "SHANGHAI",
  "SUPPLIED",
  "TAICHUNG",
  "TELEGRAPHIC",
  "THAILAND",
  "TRANSACTION",
  "UNAVAILABLE",
]);
