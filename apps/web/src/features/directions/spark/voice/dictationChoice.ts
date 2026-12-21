import {
  DEFAULT_LANGUAGE,
  DICTATION_LANGUAGES,
  type DictationLanguageId,
} from "./dictationLanguage";

/** Where a person chose to have their voice turned into text. "Not now" is not kept: it decides nothing. */
export type KeptChoice = "device" | "service";

// The person's id is in the key, so on a shared computer one person's choice is never another's.
// Nothing clears it at sign-out: the app has no one place that clears preferences (only drafts go),
// and a choice about where one's own voice is heard is safe to keep for that person.
//
// Two things are kept, and they differ on purpose. Agreeing to the browser's speech service is a
// consent about where the voice goes, so it is the person's, once, for every language (the key
// this story's predecessor used). The speech files on the computer are one pack per language, so
// "set up" is kept per language. An older kept "device" was an English pack: it is read as that,
// for English only, and never rewritten.
const personKey = (userId: string) => `op.spark.dictation.${userId}`;
const packKey = (userId: string, language: DictationLanguageId) =>
  `op.spark.dictation.${userId}.${language}`;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readChoice(
  userId: string | undefined,
  language: DictationLanguageId,
): KeptChoice | null {
  if (userId === undefined) return null;
  if (read(packKey(userId, language)) === "device") return "device";
  const older = read(personKey(userId));
  if (older === "device")
    return language === DEFAULT_LANGUAGE ? "device" : null;
  return older === "service" ? "service" : null;
}

/**
 * True once this person has kept any choice in this browser: a consent to the speech service, or
 * the set-up of any language's pack. It shows the browser has answered a dictation question before.
 */
export function hasDictatedHere(userId: string | undefined): boolean {
  if (userId === undefined) return false;
  const older = read(personKey(userId));
  if (older === "device" || older === "service") return true;
  return DICTATION_LANGUAGES.some(
    (language) => read(packKey(userId, language.id)) === "device",
  );
}

export function keepChoice(
  userId: string | undefined,
  choice: KeptChoice,
  language: DictationLanguageId,
) {
  if (userId === undefined) return;
  try {
    if (choice === "device") {
      window.localStorage.setItem(packKey(userId, language), "device");
      return;
    }
    // The service consent replaces the older single value: keep an older English "device" first.
    if (read(personKey(userId)) === "device") {
      window.localStorage.setItem(packKey(userId, DEFAULT_LANGUAGE), "device");
    }
    window.localStorage.setItem(personKey(userId), "service");
  } catch {
    // Blocked storage: the notice is shown again next time, which is safe.
  }
}

/** Forgets the set-up of one language's pack. The consent to the service is the person's to keep. */
export function forgetChoice(
  userId: string | undefined,
  language: DictationLanguageId,
) {
  if (userId === undefined) return;
  try {
    window.localStorage.removeItem(packKey(userId, language));
    if (
      language === DEFAULT_LANGUAGE &&
      window.localStorage.getItem(personKey(userId)) === "device"
    ) {
      window.localStorage.removeItem(personKey(userId));
    }
  } catch {
    // Nothing kept to forget.
  }
}
