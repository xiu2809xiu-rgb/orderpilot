import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SPARK_DICTATE_ID } from "../sparkIds";
import type { Offer } from "./useSpeechInput";

interface DictationNoticeProps {
  offers: Offer[];
  /** The language in English words: the speech files to download are that language's. */
  language: string;
  onChoose: (offer: Offer) => void;
}

/**
 * What the person is told before their voice is turned into text, and where.
 * Focus goes to its first button when it opens and back to the microphone
 * when it goes; Escape is "Not now" (the panel hands it over).
 */
export function DictationNotice({
  offers,
  language,
  onChoose,
}: DictationNoticeProps) {
  const { t } = useTranslation("directions-spark");
  const titleId = useId();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    return () => {
      // Only when focus was lost with the notice: a person who went on typing keeps the field.
      const now = document.activeElement;
      if (now === null || now === document.body) {
        document.getElementById(SPARK_DICTATE_ID)?.focus();
      }
    };
  }, []);
  const device = offers.includes("device");
  const service = offers.includes("service");
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-2 rounded-md border border-border bg-card p-3"
    >
      <h3 id={titleId} className="fs-14 font-medium text-foreground">
        {t("input.dictation.notice.title")}
      </h3>
      {device ? (
        <p className="fs-12 text-muted-foreground">
          {t("input.dictation.notice.device", { language })}
        </p>
      ) : null}
      {service ? (
        <p className="fs-12 text-muted-foreground">
          {t("input.dictation.notice.service")}
        </p>
      ) : null}
      <p className="fs-12 text-muted-foreground">
        {t("input.dictation.notice.always")}
      </p>
      <div className="flex flex-wrap gap-2">
        {offers.map((offer, index) => (
          <Button
            key={offer}
            ref={index === 0 ? first : undefined}
            type="button"
            size="sm"
            variant={offer === "later" ? "ghost" : "outline"}
            onClick={() => {
              onChoose(offer);
            }}
          >
            {t(
              offer === "device"
                ? "input.dictation.notice.setUp"
                : offer === "service"
                  ? "input.dictation.notice.useService"
                  : "input.dictation.notice.later",
            )}
          </Button>
        ))}
      </div>
    </section>
  );
}
