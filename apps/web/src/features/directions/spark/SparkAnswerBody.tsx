import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SparkMessage } from "@orderpilot/shared";
import "@/components/kit/kit.css";
import { cn } from "@/lib/utils";
import { foundPapersOf } from "./foundPapers";
import { SparkRichText } from "./SparkRichText";
import { SparkOpens } from "./SparkOpens";
import { SparkPaperList } from "./SparkPaperList";
import { SparkSources } from "./SparkSources";
import { noSourceWords, providerWords } from "./sparkWords";
import { useOpenOffers } from "./useOpenOffers";
import { linkTableOf } from "./sparkInlineLinks";
import { countWords, parseSparkText, takeWords } from "./sparkMarkdown";
import { useWordCount } from "./useWordCount";

interface SparkAnswerBodyProps {
  answer: SparkMessage;
  /** True for an answer that has just arrived: its words are written in, and its sources come last. */
  fresh: boolean;
}

/**
 * Spark's answer as Spark's: who wrote it, then its text, written in word by
 * word when it has just arrived (whole under reduced motion), then the papers
 * that a search found, the places it offers to open and what it looked at. The
 * text is read as a small built-in markdown (sparkMarkdown.ts, ADR 0091) into
 * plain data and drawn as text nodes: there is no HTML path, so nothing in it
 * can become markup, a button or a figure the app asserts. The only links in
 * the text are record numbers that Spark's own sources vouch for.
 */
export function SparkAnswerBody({ answer, fresh }: SparkAnswerBodyProps) {
  const { t } = useTranslation("directions-spark");
  const [revealed, setRevealed] = useState(!fresh);
  const writing = !revealed;
  const blocks = useMemo(() => parseSparkText(answer.text), [answer.text]);
  const table = useMemo(() => linkTableOf(answer.sources), [answer.sources]);
  const { lists, others } = useMemo(
    () => foundPapersOf(answer.sources),
    [answer.sources],
  );
  const total = useMemo(() => countWords(blocks), [blocks]);
  const count = useWordCount(total, writing, revealed, () => {
    setRevealed(true);
  });
  const shown = useMemo(
    () => (revealed ? blocks : takeWords(blocks, count)),
    [revealed, blocks, count],
  );
  const by = providerWords(t, answer.provider);
  const offers = useOpenOffers()(answer.opens);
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
      {blocks.length > 0 ? (
        <div className="fs-14 text-foreground">
          <p className="sr-only">{t("thread.spark")}: </p>
          {/* The shimmer is a style on the box, not a wrapper element, so lists stay valid. */}
          <div
            className={cn(
              "spark-rich flex flex-col gap-2",
              writing && "kit-shiny-text text-muted-foreground",
            )}
          >
            <SparkRichText blocks={shown} table={table} />
          </div>
        </div>
      ) : null}
      {revealed ? (
        <>
          {lists.map((list) => (
            <SparkPaperList key={list.key} list={list} />
          ))}
          {offers.length > 0 ? <SparkOpens offers={offers} /> : null}
          {others.length > 0 ? <SparkSources sources={others} /> : null}
          {answer.sources.length === 0 && offers.length === 0 ? (
            <p className="fs-12 text-muted-foreground">
              {noSourceWords(t, answer.steps)}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
