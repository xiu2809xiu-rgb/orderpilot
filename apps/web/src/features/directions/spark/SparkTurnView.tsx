import { useTranslation } from "react-i18next";
import { ThoughtLine } from "@/components/kit/ThoughtLine";
import { SparkAnswerBody } from "./SparkAnswerBody";
import { SparkProblem } from "./SparkProblem";
import { failureWords, problemWords, stepWords } from "./sparkWords";
import type { Turn } from "./sparkTurns";
import { useElapsedSeconds } from "./useElapsedSeconds";

interface SparkTurnViewProps {
  turn: Turn;
  /** Only the newest turn offers Try again: an older one would answer out of order. */
  newest: boolean;
  onRetry: (id: number) => void;
}

/**
 * One exchange: what the person asked, Spark's thought line (the lookups it
 * made, and how long it took, counted while it works), and then what came of
 * the question: its answer, a failed answer, a call that did not work, or a
 * stop. Whatever the outcome, the person is told in words and not by colour.
 */
export function SparkTurnView({ turn, newest, onRetry }: SparkTurnViewProps) {
  const { t } = useTranslation("directions-spark");
  const thinking = turn.phase === "thinking";
  const elapsed = useElapsedSeconds(thinking, turn.startedAt);
  // Only a question that reached the server has lookups to show. A failed
  // answer with none has no line: "Answered without a lookup" with a check
  // would contradict the failure written under it.
  const looked =
    thinking ||
    turn.phase === "answered" ||
    (turn.phase === "failed" && (turn.answer?.steps.length ?? 0) > 0);
  const steps = thinking
    ? [t("thought.waiting")]
    : (turn.answer?.steps ?? []).map((step) => stepWords(t, step));
  const timer = thinking
    ? t("thought.seconds", { value: String(elapsed) })
    : turn.seconds === null
      ? undefined
      : t("thought.seconds", { value: turn.seconds.toFixed(1) });
  const retry = newest
    ? () => {
        onRetry(turn.id);
      }
    : undefined;
  return (
    <li className="flex flex-col gap-3">
      <div className="flex justify-end">
        {/* The corner at the foot of its own side is the small one, so the eye reads whose words these are. */}
        <p className="fs-14 max-w-[85%] rounded-(--radius-card) rounded-ee-[4px] bg-accent px-3.5 py-2.5 whitespace-pre-line text-foreground">
          <span className="sr-only">{t("thread.you")}: </span>
          {turn.question}
        </p>
      </div>
      <div data-spark-answer className="flex flex-col gap-3">
        {looked ? (
          <ThoughtLine
            working={thinking}
            label={t("thought.working")}
            doneLabel={t("thought.done", {
              count: turn.answer?.steps.length ?? 0,
            })}
            steps={steps}
            timer={timer}
            toggleHint={t("thought.toggle")}
            quiet
          />
        ) : null}
        {turn.phase === "answered" && turn.answer !== null ? (
          <SparkAnswerBody answer={turn.answer} fresh={turn.fresh} />
        ) : null}
        {turn.phase === "failed" ? (
          <SparkProblem
            text={failureWords(t, turn.answer?.errorCode ?? null)}
            onRetry={retry}
          />
        ) : null}
        {turn.phase === "problem" && turn.problem !== null ? (
          <SparkProblem
            text={problemWords(t, turn.problem)}
            traceId={turn.problem.traceId}
            // Asking again cannot change what a role is allowed to do.
            onRetry={turn.problem.kind === "denied" ? undefined : retry}
          />
        ) : null}
        {turn.phase === "stopped" ? (
          <p className="fs-14 text-muted-foreground">{t("thread.stopped")}</p>
        ) : null}
        {turn.phase === "unanswered" ? (
          <p className="fs-14 text-muted-foreground">
            {t("thread.unanswered")}
          </p>
        ) : null}
      </div>
    </li>
  );
}
