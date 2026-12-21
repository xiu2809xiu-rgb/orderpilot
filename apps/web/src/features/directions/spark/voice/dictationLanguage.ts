/**
 * The languages a person can dictate in. A closed list: a stored or
 * requested value that is not on it is English. Whether this browser can
 * recognise a language is not decided here, but at run time by the browser
 * (`available()`), and it can differ between browsers and machines. The
 * names people read, each in its own script and in English, are words and live
 * in the locale file (`input.dictation.language`).
 */
export const DICTATION_LANGUAGES = [
  { id: "en", tag: "en-US" },
  { id: "zh", tag: "zh-CN" },
  { id: "ms", tag: "ms-MY" },
  { id: "ta", tag: "ta-IN" },
  { id: "hi", tag: "hi-IN" },
] as const;

export type DictationLanguageId = (typeof DICTATION_LANGUAGES)[number]["id"];

/** English, with the tag every browser's documentation names (en-SG was never tried). */
export const DEFAULT_LANGUAGE: DictationLanguageId = "en";

export function isLanguageId(value: unknown): value is DictationLanguageId {
  return DICTATION_LANGUAGES.some((language) => language.id === value);
}

export function languageTag(id: DictationLanguageId): string {
  const found = DICTATION_LANGUAGES.find((language) => language.id === id);
  return found?.tag ?? "en-US";
}

// Its own prefix, apart from the kept choice's, so no person's id can make the two keys meet.
// Like the choice, it is not cleared at sign-out: the app has no one place that clears
// preferences, the person's id keeps a shared computer's people apart, and a language
// is no secret.
const keyOf = (userId: string) => `op.spark.dictationLang.${userId}`;

export function readLanguage(userId: string | undefined): DictationLanguageId {
  if (userId === undefined) return DEFAULT_LANGUAGE;
  try {
    const stored = window.localStorage.getItem(keyOf(userId));
    return isLanguageId(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function keepLanguage(
  userId: string | undefined,
  language: DictationLanguageId,
) {
  if (userId === undefined) return;
  try {
    window.localStorage.setItem(keyOf(userId), language);
  } catch {
    // Blocked storage: English again next time, which is safe.
  }
}
