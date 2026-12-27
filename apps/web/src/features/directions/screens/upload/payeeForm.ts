import {
  BANK_DETAIL_CODES,
  BANK_DETAIL_KEYS,
  bankDetailCodeOf,
  payeeDetailWaySchema,
  type BankDetailCode,
  type BankDetailKey,
  type PayeeDetailWay,
} from "@orderpilot/shared";
import { z } from "zod";
import { requiredLookup, type LookupValue } from "@/components/form";
import { ApiError } from "@/lib/api/errors";
import type { DocumentPayeeDecideBody } from "@/lib/api/generated/model";
import type { Translate } from "@/lib/translate";
import type { Payee, PayeeDetail } from "./payeeState";
import { isRefusalCode, refusalOf } from "./refusalCode";

/** One bank detail as the form holds it. What was typed stays here until it is sent. */
interface DetailValue {
  how: PayeeDetailWay;
  value: string;
}

export interface PayeeFormValues {
  vendor: LookupValue | null;
  details: Record<BankDetailKey, DetailValue>;
}

/** The same once it was checked: a vendor was picked. */
export interface PayeeFormSent extends PayeeFormValues {
  vendor: LookupValue;
}

/**
 * As printed where the page prints one that can be taken, left out where it
 * prints none, and typed everywhere else. What a person typed before was sealed
 * by the server and never comes back, so it is typed again.
 */
function firstWay(detail: PayeeDetail | undefined): PayeeDetailWay {
  if (detail === undefined) return "NONE";
  if (detail.given === "TYPED") return "TYPED";
  if (detail.found === "read") return "READ";
  return detail.found === "none" ? "NONE" : "TYPED";
}

export function payeeFormStart(payee: Payee): PayeeFormValues {
  const start = (key: BankDetailKey): DetailValue => ({
    how: firstWay(payee.details.find((detail) => detail.key === key)),
    value: "",
  });
  const number = payee.decision?.vendorNo ?? null;
  return {
    vendor:
      number === null
        ? null
        : { number, name: payee.decision?.vendorName ?? "" },
    details: {
      bankAccountNo: start("bankAccountNo"),
      swiftCode: start("swiftCode"),
      iban: start("iban"),
    },
  };
}

const problem = (key: BankDetailKey, code: BankDetailCode, t: Translate) =>
  t(`payee.problems.${code}.${key}`);

/** The server judges a typed detail by the same rule, so a mistake is told before anything is sent. */
export function payeeFormSchema(t: Translate) {
  const detail = (key: BankDetailKey) =>
    z
      .object({ how: payeeDetailWaySchema, value: z.string() })
      .superRefine(({ how, value }, context) => {
        const code = how === "TYPED" ? bankDetailCodeOf(key, value) : null;
        if (code === null) return;
        context.addIssue({
          code: "custom",
          path: ["value"],
          message: problem(key, code, t),
        });
      });
  return z.object({
    vendor: requiredLookup(t("payee.form.vendorMissing")),
    details: z.object({
      bankAccountNo: detail("bankAccountNo"),
      swiftCode: detail("swiftCode"),
      iban: detail("iban"),
    }),
  });
}

/** What a save sends: the vendor's number, never the name, and a value only where one was typed. */
export function payeeBodyOf(
  values: PayeeFormSent,
  documentVersion: number,
): DocumentPayeeDecideBody {
  const given = ({ how, value }: DetailValue) =>
    how === "TYPED" ? { how, value } : { how };
  return {
    issuer: "VENDOR",
    documentVersion,
    vendorNo: values.vendor.number,
    details: {
      bankAccountNo: given(values.details.bankAccountNo),
      swiftCode: given(values.details.swiftCode),
      iban: given(values.details.iban),
    },
  };
}

/** The server's names of the parts of a decision, and the fields of the form they are shown at. */
export const PAYEE_FORM_PATHS = {
  vendorNo: "vendor",
  "details.bankAccountNo": "details.bankAccountNo.value",
  "details.swiftCode": "details.swiftCode.value",
  "details.iban": "details.iban.value",
} as const;

/** The words of one refused part, or null for a path or a code this form does not know. */
function wordsAt(path: string, code: string, t: Translate): string | null {
  if (!(path in PAYEE_FORM_PATHS) || !isRefusalCode(code)) return null;
  const key = BANK_DETAIL_KEYS.find((name) => path === `details.${name}`);
  const typed = BANK_DETAIL_CODES.find((name) => name === code);
  // A refused number is told as the form itself would have told it.
  return key && typed ? problem(key, typed, t) : t(`found.refusal.${code}`);
}

/**
 * A refused save in this page's own words: at the field it is about, or for the
 * whole form. The server gives a code and never repeats what was typed. A fault
 * with no code (the network, a 5xx) stays as it is and gets the app's words.
 */
export function wordedRefusal(error: unknown, t: Translate): unknown {
  if (!(error instanceof ApiError)) return error;
  const { code } = refusalOf("document", "payee", error);
  const said =
    code !== null
      ? t(`found.refusal.${code === "stale" ? "staleDocument" : code}`)
      : // An upload that was deleted meanwhile (ADR 0090).
        error.status === 404
        ? t("found.refusal.removed")
        : null;
  if (said === null) return error;
  const placed = error.details.flatMap(({ path, message }) => {
    const words = wordsAt(path, message, t);
    return words === null ? [] : [{ path, message: words }];
  });
  return new ApiError(error.code, said, error.status, error.traceId, placed);
}
