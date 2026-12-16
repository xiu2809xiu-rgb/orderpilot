import { useTranslation } from "react-i18next";
import type { Dictation } from "./useSpeechInput";

/**
 * The one polite live region of dictation. Its words change only when the
 * phase does, and it never holds the words being heard: a screen reader would
 * read each guess aloud.
 */
export function DictationStatus({
  dictation,
}: {
  dictation: Pick<Dictation, "phase" | "where" | "problem" | "done">;
}) {
  const { t } = useTranslation("directions-spark");
  const { phase, where, problem, done } = dictation;
  const base = "input.dictation";
  let words = "";
  if (problem !== null) words = t(`${base}.problem.${problem}`);
  else if (phase === "preparing") words = t(`${base}.status.preparing`);
  else if (phase === "waiting") words = t(`${base}.status.waiting`);
  else if (phase === "listening") {
    words = t(
      where === "service"
        ? `${base}.status.listeningService`
        : `${base}.status.listeningDevice`,
    );
  } else if (done) words = t(`${base}.status.done`);
  return (
    <p
      role="status"
      className={words === "" ? "sr-only" : "fs-12 text-muted-foreground"}
    >
      {words}
    </p>
  );
}
