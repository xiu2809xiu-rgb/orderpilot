import { Mic } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SPARK_DICTATE_ID } from "../sparkIds";

interface DictationButtonProps {
  /** A session is running: the button is its switch. */
  pressed: boolean;
  /** The language in English words, so the name says what will be heard. */
  languageName: string;
  onPress: () => void;
}

/**
 * The microphone. Its name stays the same while it is pressed (aria-pressed
 * says the rest), and a still ring shows it is listening: no pulse, so
 * nothing moves. It is never disabled: a press in a blocked state says why.
 */
export function DictationButton({
  pressed,
  languageName,
  onPress,
}: DictationButtonProps) {
  const { t } = useTranslation("directions-spark");
  const name = t("input.dictation.button", { language: languageName });
  return (
    <Button
      id={SPARK_DICTATE_ID}
      type="button"
      variant="ghost"
      size="icon"
      aria-label={name}
      title={name}
      aria-pressed={pressed}
      onClick={onPress}
      className="shrink-0 aria-pressed:bg-accent aria-pressed:ring-2 aria-pressed:ring-ring"
    >
      <Mic aria-hidden="true" />
    </Button>
  );
}
