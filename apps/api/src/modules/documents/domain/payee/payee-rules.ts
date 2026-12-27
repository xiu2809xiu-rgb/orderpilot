import {
  BANK_DETAIL_KEYS,
  bankDetailCodeOf,
  type BankDetailCode,
  type BankDetailKey,
  type GivenBankDetail,
  type PayeeDetailWay,
  type PayeeIssuer,
} from "@orderpilot/shared";
import {
  normaliseBankField,
  type RawBankDetails,
} from "../../../governance/domain/bank-details.js";
import type { PaymentBox, PrintedParties } from "./payment-box.js";

type Paper = Omit<PrintedParties, "payeeName">;

export type PayeeProblemCode =
  BankDetailCode | "detail_printed" | "detail_not_read";

/** What is wrong with one detail of a decision. Never its value. */
export interface PayeeProblem {
  readonly key: BankDetailKey;
  readonly code: PayeeProblemCode;
}

/**
 * How a detail was given, for the audit row. `TYPED_OVER` is typed although the
 * page prints another one, and `NONE_OVER` is none although the page may print
 * one: both are allowed, because a rule can read the wrong number, and worth a
 * word of their own, because they are also how a changed account could be kept
 * quiet.
 */
export type PayeeDetailNote = PayeeDetailWay | "TYPED_OVER" | "NONE_OVER";

export type GivenDetails = Readonly<Record<BankDetailKey, GivenBankDetail>>;

export type DetailsOutcome =
  | {
      readonly ok: true;
      /** In memory only, on the way to being sealed. */
      readonly raw: RawBankDetails;
      readonly notes: Readonly<Record<BankDetailKey, PayeeDetailNote>>;
    }
  | { readonly ok: false; readonly problems: readonly PayeeProblem[] };

/**
 * The rules of who a proforma invoice asks to be paid (#633, ADR 0113). A
 * vendor's paper is made out to Spectra; our own asks for Spectra to be paid.
 * A name is good enough to suggest, and to need no question about our own
 * papers. It never picks a vendor: a person does, by number.
 */
export class PayeeRules {
  suggested(paper: Paper): PayeeIssuer | null {
    if (paper.madeOutToUs === paper.payeeIsUs) return null;
    return paper.madeOutToUs ? "VENDOR" : "OWN";
  }

  /**
   * Whether "our own" can be true: not of a paper that is made out to Spectra
   * and asks for somebody else. That is the one answer that would skip the
   * comparison of a vendor's account, so it is not a person's to give.
   */
  mayBeOurs(paper: Paper): boolean {
    return !paper.madeOutToUs || paper.payeeIsUs;
  }

  /**
   * Whether Confirm the document waits for a person. Our own paper needs no
   * answer when its own text says so. A payee that a model read from a picture
   * is not the paper's word, so that one is asked about. "Our own" counts only
   * while it can be true: the customer's name can be corrected to Spectra after
   * somebody decided.
   */
  isLeft(decided: PayeeIssuer | null, paper: Paper): boolean {
    if (decided === "VENDOR") return false;
    if (decided === "OWN") return !this.mayBeOurs(paper);
    return this.suggested(paper) !== "OWN" || paper.payeeFromPicture;
  }

  /** Every problem at once, so a person mends them in one go. */
  judge(given: GivenDetails, box: PaymentBox): DetailsOutcome {
    const problems: PayeeProblem[] = [];
    const raw: Partial<Record<BankDetailKey, string>> = {};
    const notes: Partial<Record<BankDetailKey, PayeeDetailNote>> = {};
    for (const key of BANK_DETAIL_KEYS) {
      const answer = given[key];
      const found = box.details.find((detail) => detail.key === key)?.found;
      const printed = box.printedValue(key);
      if (answer.how === "NONE") {
        const isUnclear = found === "unclear";
        if (found !== "none" && !isUnclear) {
          problems.push({ key, code: "detail_printed" });
        }
        notes[key] = isUnclear ? "NONE_OVER" : "NONE";
        continue;
      }
      if (answer.how === "READ") {
        if (printed === null) problems.push({ key, code: "detail_not_read" });
        else raw[key] = printed;
        notes[key] = "READ";
        continue;
      }
      const code = bankDetailCodeOf(key, answer.value);
      if (code !== null) problems.push({ key, code });
      raw[key] = answer.value;
      const same =
        printed === null ||
        normaliseBankField(key, printed) ===
          normaliseBankField(key, answer.value);
      notes[key] = same ? "TYPED" : "TYPED_OVER";
    }
    if (problems.length > 0) return { ok: false, problems };
    return {
      ok: true,
      raw,
      notes: notes as Record<BankDetailKey, PayeeDetailNote>,
    };
  }
}
