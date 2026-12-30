import { useTranslation } from "react-i18next";
import type { Dictation } from "./useSpeechInput";

/**
 * The one polite live region of dictation. Its words change only when the
 * phase does, and it never holds the words being heard: a screen reader would
 * read each guess aloud. A language just chosen is said and not shown, because
 * the field beside the microphone shows it. It stands over the question: under
 * it, each change would push the microphone from under the finger on it.
 */
export function DictationStatus({
  dictation,
  language,
  languageChanged = false,
}: {
  dictation: Pick<Dictation, "phase" | "where" | "problem" | "done">;
  /** The language in English words, for the words that name it. */
  language: string;
  /** The language was just chosen: said once, while nothing else is. */
  languageChanged?: boolean;
}) {
  const { t } = useTranslation("directions-spark");
  const { phase, where, problem, done } = dictation;
  const base = "input.dictation";
  let words = "";
  let shown = true;
  if (problem !== null) words = t(`${base}.problem.${problem}`, { language });
  else if (phase === "preparing") words = t(`${base}.status.preparing`);
  else if (phase === "waiting") words = t(`${base}.status.waiting`);
  else if (phase === "listening") {
    words = t(
      where === "service"
        ? `${base}.status.listeningService`
        : `${base}.status.listeningDevice`,
    );
  } else if (done) words = t(`${base}.status.done`);
  else if (languageChanged && phase === "idle") {
    words = t(`${base}.status.language`, { language });
    shown = false;
  }
  return (
    <p
      role="status"
      className={
        shown && words !== "" ? "fs-12 text-muted-foreground" : "sr-only"
      }
    >
      {words}
    </p>
  );
}
