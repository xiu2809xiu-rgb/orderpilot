import { RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

interface SparkProblemProps {
  /** What happened, in a sentence. */
  text: string;
  /** For a person to quote to whoever looks into it. */
  traceId?: string | null;
  /** Asks the question again. Left out where asking again cannot help. */
  onRetry?: () => void;
}

/**
 * A question that came to nothing: the answer failed, the call failed, or
 * the role may not ask. It says what happened and, where asking again could
 * help, offers to.
 */
export function SparkProblem({ text, traceId, onRetry }: SparkProblemProps) {
  const { t } = useTranslation("directions-spark");
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="fs-14 text-foreground">{text}</p>
      {traceId ? (
        <p className="fs-12 text-muted-foreground">
          {t("problem.trace", { traceId })}
        </p>
      ) : null}
      {onRetry ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          <RotateCcw aria-hidden="true" />
          {t("thread.retry")}
        </Button>
      ) : null}
    </div>
  );
}
