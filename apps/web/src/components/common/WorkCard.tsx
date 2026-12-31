import { useTranslation } from "react-i18next";
import { ProgressBar } from "./ProgressBar";

/** What long work counts, so that it can say how far it has got. */
export type WorkUnit = "rows" | "papers";

interface WorkCardProps {
  /** What is being done: "Preparing the file". */
  label: string;
  steps: number;
  /** How many of its steps are done. */
  step: number;
  /** How much of the step under way is done, from 0 to 1. */
  share: number;
  /** How much of it is there, once somebody knows how much there is. */
  count?: { done: number; total: number } | undefined;
  unit?: WorkUnit;
}

/**
 * How far long work has got, in the corner. It has the look of the message that
 * takes its place at the end. `startWork` shows it.
 */
export function WorkCard({
  label,
  steps,
  step,
  share,
  count,
  unit = "rows",
}: WorkCardProps) {
  const { t } = useTranslation("components");
  const words = count
    ? t(`work.${unit}`, { ...count, count: count.total })
    : undefined;
  return (
    <div
      data-slot="work-card"
      className="pointer-events-auto flex w-full flex-col gap-2 rounded-lg border bg-popover px-s2 py-3 text-sm text-popover-foreground shadow-md"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-s1">
        <p className="font-medium">{label}</p>
        {/* Said by the bar itself, as its value. */}
        <p aria-hidden="true" className="text-muted-foreground tabular-nums">
          {words}
        </p>
      </div>
      <ProgressBar
        label={label}
        value={((step + share) / steps) * 100}
        valueText={words}
        parts={steps}
        running
      />
    </div>
  );
}
