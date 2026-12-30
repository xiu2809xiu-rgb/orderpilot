import { formatDay } from "@/lib/format";
import { DaysLate } from "./DaysLate";
import "./record.css";

/** The day goods are expected, after how late they are when that day has passed. */
export function ExpectedOn({
  date,
  daysLate,
}: {
  date: string;
  daysLate: number;
}) {
  if (daysLate === 0) return formatDay(date);
  return (
    <span className="rec-state">
      <DaysLate days={daysLate} />{" "}
      <span className="text-muted-foreground tabular-nums">
        {formatDay(date)}
      </span>
    </span>
  );
}
