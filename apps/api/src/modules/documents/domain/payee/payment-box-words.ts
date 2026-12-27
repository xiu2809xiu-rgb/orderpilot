import type { BankDetailKey } from "@orderpilot/shared";
import { PI_VOCABULARY } from "../extraction/pi-rule-words.js";
import { LABEL_ROWS } from "../extraction/po-rule-words.js";
import { wordsOf } from "../extraction/po-rule-pieces.js";

// The words a payment box is read with (#633, ADR 0113). An entry is here
// because such papers from many companies use it, never because one demo file
// does. Every other word of a PI that names something is a caption: what stands
// after it is not the value of the label before it.

/** What a label of the payment box names: a bank detail, the payee, or who the paper is made out to. Null for a caption. */
export type BoxTarget = BankDetailKey | "payee" | "madeOutTo";

export interface BoxLabel {
  readonly words: readonly string[];
  readonly target: BoxTarget | null;
  /** A common word ("Account", "To"): it counts only before a colon, or as the whole piece. */
  readonly weak: boolean;
}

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
const SWIFT = [
  "swift",
  "swift code",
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
const PAYEE = [
  "beneficiary",
  "beneficiary name",
  "beneficiary's name",
  "beneficiary company",
  "name of beneficiary",
  "account name",
  "acct name",
  "acc name",
  "a/c name",
  "name of account",
  "account title",
  "account holder",
  "account holder name",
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

/** Accounts that are not a bank's, the headings of a box, and the words that stand around a bank's. */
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
  "customer account",
  "customer account no",
  "customer account number",
  "your account",
  "your account no",
  "your account number",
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
  "intermediary bank",
  "correspondent bank",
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

/** Words that say too little on their own to be a label. */
const WEAK: readonly { phrase: string; target: BoxTarget }[] = [
  { phrase: "account", target: "bankAccountNo" },
  { phrase: "a/c", target: "bankAccountNo" },
  { phrase: "to", target: "madeOutTo" },
];

const labelsFor = (
  phrases: readonly string[],
  target: BoxTarget | null,
  weak = false,
): BoxLabel[] =>
  phrases.map((phrase) => ({
    words: wordsOf(phrase).map((word) => word.w),
    target,
    weak,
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
  ...WEAK.flatMap(({ phrase, target }) => labelsFor([phrase], target, true)),
  ...labelsFor(CAPTIONS, null),
].sort((a, b) => b.words.length - a.words.length);
