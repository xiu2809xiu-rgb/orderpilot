import {
  PaymentBoxReader,
  type PaymentBox,
} from "../../src/modules/documents/domain/payee/payment-box-reader.js";
import { rulePages, type RuleRowSpec } from "./rule-pages.js";

// A payment box laid out by hand, and what the reader finds in it (#633).
// Every detail here is made up, and is shaped so that nobody takes it for real.

export const ACCOUNT = "0000 0000 0001";
export const SWIFT = "DEMOZZ00XXX";
export const IBAN = "ZZ00 DEMO 0000 0000 0000 01";

/** Reads one page of rows. */
export const readRows = (...rows: RuleRowSpec[]): PaymentBox =>
  new PaymentBoxReader().read(rulePages(rows));

/** Each detail as "how it was found: what it would be sealed as". */
export const summaryOf = (box: PaymentBox): Record<string, string> =>
  Object.fromEntries(
    box.details.map(({ key, found }) => [
      key,
      `${found}: ${box.printedValue(key) ?? "-"}`,
    ]),
  );

export const NOTHING = {
  bankAccountNo: "none: -",
  swiftCode: "none: -",
  iban: "none: -",
};
