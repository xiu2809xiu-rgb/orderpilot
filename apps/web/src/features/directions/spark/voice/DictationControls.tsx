import { DictationButton } from "./DictationButton";
import { DictationLanguagePicker } from "./DictationLanguagePicker";
import type { useSparkDictation } from "./useSparkDictation";

interface DictationControlsProps {
  dictation: Pick<
    ReturnType<typeof useSparkDictation>,
    "phase" | "pressed" | "press" | "language" | "setLanguage"
  >;
  /** The language in English words, for the microphone's name. */
  languageName: string;
}

/**
 * The language and the microphone, side by side before Send: what will be heard
 * stands next to what starts the listening. The language does not change under
 * a session, so it is locked for as long as one runs.
 */
export function DictationControls({
  dictation,
  languageName,
}: DictationControlsProps) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <DictationLanguagePicker
        language={dictation.language}
        onChange={dictation.setLanguage}
        disabled={dictation.phase !== "idle"}
      />
      <DictationButton
        pressed={dictation.pressed}
        languageName={languageName}
        onPress={dictation.press}
      />
    </div>
  );
}
