import { useTranslation } from "react-i18next";
import { DictationLanguagePicker } from "./DictationLanguagePicker";
import type { DictationLanguageId } from "./dictationLanguage";

interface DictationLanguageRowProps {
  language: DictationLanguageId;
  onLanguage: (language: DictationLanguageId) => void;
  /** Anything but idle: the language does not change under a session. */
  locked: boolean;
}

/**
 * The language of dictation on its own row under the input, so the field
 * keeps its width. The select carries its own name; the visible label is
 * hidden from screen readers so the name is not read twice.
 */
export function DictationLanguageRow({
  language,
  onLanguage,
  locked,
}: DictationLanguageRowProps) {
  const { t } = useTranslation("directions-spark");
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className="fs-12 text-muted-foreground">
        {t("input.dictation.language.label")}
      </span>
      <DictationLanguagePicker
        language={language}
        onChange={onLanguage}
        disabled={locked}
      />
    </div>
  );
}
