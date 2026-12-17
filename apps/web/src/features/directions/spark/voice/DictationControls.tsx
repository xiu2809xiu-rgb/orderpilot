import { DictationButton } from "./DictationButton";
import { DictationLanguagePicker } from "./DictationLanguagePicker";
import type { DictationLanguageId } from "./dictationLanguage";
import type { Dictation } from "./useSpeechInput";

interface DictationControlsProps {
  dictation: Pick<Dictation, "phase" | "pressed" | "press">;
  language: DictationLanguageId;
  /** The language in English words, for the microphone's name. */
  languageName: string;
  onLanguage: (language: DictationLanguageId) => void;
}

/** The language and the microphone, side by side before Send. */
export function DictationControls({
  dictation,
  language,
  languageName,
  onLanguage,
}: DictationControlsProps) {
  return (
    <>
      <DictationLanguagePicker
        language={language}
        onChange={onLanguage}
        disabled={dictation.phase !== "idle"}
      />
      <DictationButton
        pressed={dictation.pressed}
        languageName={languageName}
        onPress={dictation.press}
      />
    </>
  );
}
