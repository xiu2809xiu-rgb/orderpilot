import i18n from "@/i18n";
import type { Translate } from "@/lib/translate";
import type { Payee } from "./payeeState";
import { midSentence } from "./reviewState";

type Check = NonNullable<Payee["check"]>;

/** The key of a check's words: a key of the word list cannot hold the hyphen of `no-details`. */
export const CHECK_KEY = {
  match: "match",
  differs: "differs",
  "no-details": "noDetails",
} as const satisfies Record<Check["outcome"], string>;

/** What the comparison with the details on record found, in a sentence. */
export function checkWords(check: Check, t: Translate): string {
  const names = check.differingFields.map((key) =>
    midSentence(t(`payee.details.names.${key}`)),
  );
  return t(`payee.check.${CHECK_KEY[check.outcome]}.text`, {
    count: names.length,
    list: new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(
      names,
    ),
  });
}
