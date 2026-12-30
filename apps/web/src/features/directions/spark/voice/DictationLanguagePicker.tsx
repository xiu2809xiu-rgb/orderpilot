import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SelectMenu } from "@/components/common/SelectMenu";
import { SPARK_DICTATE_ID } from "../sparkIds";
import {
  DICTATION_LANGUAGES,
  type DictationLanguageId,
} from "./dictationLanguage";

/** No edge and no ground of its own until it is pointed at, opened or reached with the keys. */
const QUIET =
  "w-auto border-transparent bg-transparent ps-3 pe-2 text-muted-foreground hover:border-transparent hover:bg-(--dx-hover-bg) hover:text-foreground data-[state=open]:bg-(--dx-hover-bg) data-[state=open]:text-foreground in-data-pointing:focus-visible:border-transparent disabled:hover:border-transparent disabled:hover:bg-transparent";

interface DictationLanguagePickerProps {
  language: DictationLanguageId;
  onChange: (language: DictationLanguageId) => void;
  /** Anything but idle: the language does not change under a session. */
  disabled: boolean;
}

/**
 * The language of dictation. Each option is in its own script and carries its
 * own `lang`, so a screen reader voices it in that language. It is drawn as
 * quietly as the microphone beside it, inside the box of the question. When it is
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
      fitsChoice
      className={QUIET}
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
