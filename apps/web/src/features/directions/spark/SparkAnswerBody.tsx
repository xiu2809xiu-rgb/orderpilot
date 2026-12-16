import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SparkMessage } from "@orderpilot/shared";
import { ShinyText } from "@/components/kit/ShinyText";
import { SparkSources } from "./SparkSources";
import { providerWords } from "./sparkWords";
import { useWordStream } from "./useWordStream";

interface SparkAnswerBodyProps {
  answer: SparkMessage;
  /** True for an answer that has just arrived: its words are written in, and its sources come last. */
  fresh: boolean;
}

/**
 * Spark's answer as Spark's: who wrote it, then its text, written in word by
 * word when it has just arrived (whole under reduced motion), then what it
 * looked at. The text is plain text with its line breaks, never HTML or
 * markdown, so nothing in it can become a link, a button or a figure the app
 * asserts.
 */
export function SparkAnswerBody({ answer, fresh }: SparkAnswerBodyProps) {
  const { t } = useTranslation("directions-spark");
  const [revealed, setRevealed] = useState(!fresh);
  const writing = !revealed;
  const shown = useWordStream(answer.text, writing, revealed, () => {
    setRevealed(true);
  });
  const by = providerWords(t, answer.provider);
  return (
    <div className="flex flex-col gap-3">
      {by === null ? null : (
        <p
          className="fs-12 w-fit border border-border px-2 py-0.5 text-muted-foreground"
          style={{ borderRadius: "var(--radius-control)" }}
        >
          <span className="sr-only">{t("answer.by")} </span>
          {by}
        </p>
      )}
      <p className="fs-14 whitespace-pre-line text-foreground">
        <span className="sr-only">{t("thread.spark")}: </span>
        {writing ? (
          <ShinyText className="block whitespace-pre-line">{shown}</ShinyText>
        ) : (
          shown
        )}
      </p>
      {revealed && answer.sources.length > 0 ? (
        <SparkSources sources={answer.sources} />
      ) : null}
    </div>
  );
}
