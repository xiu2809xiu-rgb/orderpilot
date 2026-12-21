import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SPARK_DICTATE_ID } from "../sparkIds";
import {
  DICTATION_LANGUAGES,
  isLanguageId,
  type DictationLanguageId,
} from "./dictationLanguage";

interface DictationLanguagePickerProps {
  language: DictationLanguageId;
  onChange: (language: DictationLanguageId) => void;
  /** Anything but idle: the language does not change under a session. */
  disabled: boolean;
}

/**
 * The language of dictation, a native select: keyboard and screen readers
 * work as they do everywhere. Each option is in its own script and carries
 * its own `lang`, so a screen reader voices it in that language. It is at
 * least 44 px tall on a touch screen. When it is locked while it holds
 * focus, focus goes to the microphone rather than being lost.
 */
export function DictationLanguagePicker({
  language,
  onChange,
  disabled,
}: DictationLanguagePickerProps) {
  const { t } = useTranslation("directions-spark");
  const focused = useRef(false);
  useEffect(() => {
    if (disabled && focused.current) {
      focused.current = false;
      document.getElementById(SPARK_DICTATE_ID)?.focus();
    }
  }, [disabled]);
  return (
    <select
      aria-label={t("input.dictation.language.label")}
      value={language}
      disabled={disabled}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
      }}
      onChange={(event) => {
        if (isLanguageId(event.target.value)) onChange(event.target.value);
      }}
      className="fs-12 h-8 max-w-28 shrink-0 rounded-md border border-border bg-background px-1 text-foreground pointer-coarse:h-11 disabled:opacity-60"
    >
      {DICTATION_LANGUAGES.map((entry) => (
        <option key={entry.id} value={entry.id} lang={entry.tag}>
          {t(`input.dictation.language.name.${entry.id}`)}
        </option>
      ))}
    </select>
  );
}
