import { useState } from "react";
import { cn } from "@/lib/utils";
import "./progress-bar.css";

interface ProgressBarProps {
  /** The real progress, from 0 to 100. Never a guess and never a timer. */
  value: number;
  /** What is in progress, for a screen reader: "Progress for report.pdf". */
  label: string;
  /** What a screen reader says instead of the percent: "Step 2 of 4, reading the text". */
  valueText?: string;
  /** How many steps the work has. Each is a part of the bar. */
  parts?: number;
  /** Something is under way whose end nobody knows yet: a light runs through what is left of its part. */
  running?: boolean;
  className?: string;
}

/** Held to 0 to 100; a value that is not a number counts as 0. */
function clamp(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

/**
 * A bar that shows only progress that has really been made. The fill glides
 * from one real value to the next (250 ms, ease-out; none under reduced motion)
 * and never moves backwards: a late, smaller reading leaves it where it is. It
 * does not run on its own, so with no new value it stands still. When the total
 * is not known, show no bar at all, or the steps of the work as its parts.
 */
export function ProgressBar({
  value,
  label,
  valueText,
  parts = 1,
  running = false,
  className,
}: ProgressBarProps) {
  const next = clamp(value);
  const [shown, setShown] = useState(next);
  // Raised during render, not in an effect, so that the first paint with a
  // larger value already has it and the bar never lags a frame behind.
  if (next > shown) setShown(next);
  // 25 of 100 with four parts: the first is full and the second is under way.
  // Rounded, because a third of 100 with three parts is a hair less than one.
  const full = Number(((shown / 100) * parts).toFixed(6));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={valueText}
      className={cn("pb-bar", className)}
    >
      {Array.from({ length: parts }, (_, part) => (
        <span
          key={part}
          data-slot="progress-part"
          data-running={
            (running && full < parts && part === Math.floor(full)) || undefined
          }
          className="pb-part"
        >
          <span
            data-slot="progress-fill"
            className="pb-fill"
            style={{
              width: `${String(Math.min(1, Math.max(0, full - part)) * 100)}%`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
