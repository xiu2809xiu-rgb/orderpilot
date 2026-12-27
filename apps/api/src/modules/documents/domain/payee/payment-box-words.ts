import type { BankDetailKey } from "@orderpilot/shared";
import { PI_VOCABULARY } from "../extraction/pi-rule-words.js";
import { CURRENCY_CODES, LABEL_ROWS } from "../extraction/po-rule-words.js";
import { wordsOf } from "../extraction/po-rule-pieces.js";

// The words a payment box is read with (#633, ADR 0113). An entry is here
// because such papers from many companies use it, never because one demo file
// does. Every other word of a PI that names something is a caption: what stands
// after it is not the value of the label before it.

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
  /** Before a number too: "A/C 0000 0000 0001". */
  | "number"
  /** Nowhere else: "payment to" stands in many a sentence. */
  | "colon"
  /** Nowhere else, and only at the start of a piece: "To:" heads an address, and "send a copy to:" does not. */
  | "start";

export interface BoxLabel {
  readonly words: readonly string[];
  readonly target: BoxTarget | null;
  readonly place: LabelPlace;
}

const BARE_ACCOUNT = ["account", "a/c"];
const ACCOUNT_NO = [
  "account number",
  "account no",
  "account #",
  "acct number",
  "acct no",
  "acct #",
  "acc number",
  "acc no",
  "a/c number",
  "a/c no",
  "a/c #",
  "bank account",
  "bank account number",
  "bank account no",
  "beneficiary account",
  "beneficiary account number",
  "beneficiary account no",
  "current account",
  "current account number",
  "current account no",
  "usd account",
  "usd account number",
  "usd account no",
];
/** Whose account it is when it is not the payee's: the reader's own with the vendor, or a carrier's. */
const OTHER_OWNERS = [
  "your",
  "customer",
  "customer's",
  "buyer",
  "buyer's",
  "client",
  "client's",
  "applicant's",
  "importer's",
  "consignee's",
  "courier",
  "freight",
  "forwarder",
  "forwarder's",
  "shipping",
  "dhl",
  "fedex",
  "tnt",
  "ups",
];
const SWIFT = [
  "swift",
  "swift code",
  "swift code no",
  "swift code number",
  "swift no",
  "swift number",
  "swift address",
  "swift bic",
  "swift bic code",
  "swift code bic",
  "bic",
  "bic code",
  "bic swift",
  "bic swift code",
  "bank swift",
  "bank swift code",
  "bank identifier code",
];
const IBAN = [
  "iban",
  "iban code",
  "iban no",
  "iban number",
  "international bank account number",
];
const ACCOUNT_NAME = [
  "account name",
  "account title",
  "account holder",
  "account holder name",
];
const PAYEE = [
  "beneficiary",
  "beneficiary name",
  "beneficiary's name",
  "beneficiary company",
  "name of beneficiary",
  ...ACCOUNT_NAME,
  // Without these, "bank account" would be read as the label of a number.
  ...["bank", "beneficiary", "current", "usd"].flatMap((which) =>
    ACCOUNT_NAME.map((label) => `${which} ${label}`),
  ),
  "acct name",
  "acc name",
  "a/c name",
  "name of account",
  "name of account holder",
  "payee",
  "payee name",
  "pay to",
  "pay to the order of",
  "payable to",
  "in favour of",
  "in favor of",
  "remit to",
  "remit payment to",
  "remittance to",
];

/** The customer's own labels of a PO and a PI, and the ones a vendor's paper adds. */
const MADE_OUT_TO = [
  ...LABEL_ROWS.filter(
    (row) => row.target === "customerName" || row.target === "billTo",
  ).flatMap((row) => row.labels),
  "buyer",
  "buyer name",
  "consignee",
  "importer",
  "messrs",
];

/** A bank the money passes through. Its codes are not the payee's. */
const OTHER_BANK = [
  "intermediary bank",
  "intermediate bank",
  "correspondent bank",
  "corresponding bank",
];

/** The headings of a box, and the words that stand around a bank's. */
const CAPTIONS = [
  "account details",
  "account information",
  "bank details",
  "bank information",
  "bank account details",
  "bank account information",
  "beneficiary details",
  "beneficiary information",
  "beneficiary bank details",
  "beneficiary account details",
  "payee details",
  "payment details",
  "payment information",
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
  "beneficiary address",
  "beneficiary bank",
  "beneficiary bank name",
  "beneficiary bank address",
  "beneficiary's bank",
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

/**
 * Longest first, so "customer account no" is never read as "account no". Two
 * labels of the same length that say the same words keep the order below, so a
 * word that names a detail wins over the same word as a caption.
 */
export const BOX_LABELS: readonly BoxLabel[] = [
  ...labelsFor(ACCOUNT_NO, "bankAccountNo"),
  ...labelsFor(SWIFT, "swiftCode"),
  ...labelsFor(IBAN, "iban"),
  ...labelsFor(PAYEE, "payee"),
  ...labelsFor(MADE_OUT_TO, "madeOutTo"),
  ...labelsFor(OTHER_BANK, "otherBank"),
  ...labelsFor(BARE_ACCOUNT, "bankAccountNo", "number"),
  ...labelsFor(["payment to", "transfer to"], "payee", "colon"),
  ...labelsFor(["to"], "madeOutTo", "start"),
  ...labelsFor(
    OTHER_OWNERS.flatMap((owner) =>
      [...ACCOUNT_NO, ...BARE_ACCOUNT].map((label) => `${owner} ${label}`),
    ),
    null,
  ),
  ...labelsFor(CAPTIONS, null),
].sort((a, b) => b.words.length - a.words.length);

/** Printed beside an account number, and no part of it. */
export const ACCOUNT_CURRENCIES: ReadonlySet<string> = new Set(
  [...CURRENCY_CODES, "cad", "chf", "cnh", "krw", "nzd", "rmb", "twd"].map(
    (code) => code.toUpperCase(),
  ),
);

/**
 * Words with the shape of a SWIFT code, down to a country's letters in the
 * fifth and sixth place: what a paper prints where its code should stand, and
 * places that stand near one.
 */
export const NOT_SWIFT_CODES: ReadonlySet<string> = new Set([
  "ATTACHED",
  "DONGGUAN",
  "MESSAGES",
  "PAKISTAN",
  "PROVIDED",
  "REQUIRED",
  "SHANGHAI",
  "SUPPLIED",
  "TAICHUNG",
  "THAILAND",
  "UNAVAILABLE",
]);
