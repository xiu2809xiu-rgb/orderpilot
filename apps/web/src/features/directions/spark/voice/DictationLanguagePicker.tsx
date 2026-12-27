import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SelectMenu } from "@/components/common/SelectMenu";
import { SPARK_DICTATE_ID } from "../sparkIds";
import {
  DICTATION_LANGUAGES,
  type DictationLanguageId,
} from "./dictationLanguage";

interface DictationLanguagePickerProps {
  language: DictationLanguageId;
  onChange: (language: DictationLanguageId) => void;
  /** Anything but idle: the language does not change under a session. */
  disabled: boolean;
}

/**
 * The language of dictation. Each option is in its own script and carries its
 * own `lang`, so a screen reader voices it in that language. When the field is
 * locked while it holds the keyboard, the keyboard goes to the microphone
 * rather than being lost.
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
    <SelectMenu
      aria-label={t("input.dictation.language.label")}
      size="sm"
      className="fs-12 w-auto shrink-0"
      value={language}
      disabled={disabled}
      options={DICTATION_LANGUAGES.map((entry) => ({
        value: entry.id,
        label: t(`input.dictation.language.name.${entry.id}`),
        lang: entry.tag,
      }))}
      onChange={onChange}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
      }}
    />
  );
}
