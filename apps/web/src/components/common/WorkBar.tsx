import { useTranslation } from "react-i18next";
import { ProgressBar } from "./ProgressBar";

interface WorkBarProps {
  /** What the whole work is, for a screen reader: "Reading customer order.pdf". */
  label: string;
  /** What is being done now, in a few words: "Reading the text". */
  now: string;
  /** How many of its steps are done. */
  done: number;
  steps: number;
  /** How much of the step under way is done, from 0 to 1, where that is really known. */
  share?: number;
  /** A finer count than the step, where there is one: "3.2 MB of 8.1 MB". */
  count?: string;
  /** False while it waits for its turn, or when nobody knows whether it goes on. */
  running?: boolean;
}

/**
 * A wait that is long enough to ask how far it is: what is being done now, the
 * step it is, and a bar with a part for each step. It fills only by what is
 * done. A short wait has a skeleton, and one button's work has its ring.
 */
export function WorkBar({
  label,
  now,
  done,
  steps,
  share = 0,
  count,
  running = true,
}: WorkBarProps) {
  const { t } = useTranslation("components");
  const step = t("work.step", { step: Math.min(done + 1, steps), steps });
  return (
    <div data-slot="work-bar" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p role="status" className="fs-20 font-semibold text-foreground">
          {now}
        </p>
        {/* Said by the bar itself, as its value. */}
        <p
          aria-hidden="true"
          className="fs-14 text-muted-foreground tabular-nums"
        >
          {count ?? step}
        </p>
      </div>
      <ProgressBar
        label={label}
        value={((done + share) / steps) * 100}
        valueText={[step, now, count].filter(Boolean).join(", ")}
        parts={steps}
        running={running}
      />
    </div>
  );
}
