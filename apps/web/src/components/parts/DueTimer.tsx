import { Clock, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { StatusChip } from "../kit/StatusChip";
import { useDueWords } from "./useDueWords";

interface DueTimerProps {
  due: Date | string;
  /** Pins the clock, for a picture or a test. Otherwise the time moves on by itself. */
  now?: Date;
  className?: string;
}

/**
 * How far a task is from its due time, in words (`useDueWords`). Late is a red
 * chip with a warning icon, due within four hours an amber chip with a clock,
 * later a quiet line with a clock. The icon and the words carry the meaning,
 * so colour never does alone.
 */
export function DueTimer({ due, now, className }: DueTimerProps) {
  const { text, tone, dueAt } = useDueWords(due, now);
  return (
    <time dateTime={dueAt.toISOString()} className={className}>
      {tone === "later" ? (
        <span
          className={cn(
            "fs-14 numeral inline-flex items-center gap-1.5 text-muted-foreground",
          )}
        >
          <Clock className="size-3.5" aria-hidden="true" />
          {text}
        </span>
      ) : (
        <StatusChip
          kind={tone === "late" ? "destructive" : "warning"}
          icon={tone === "late" ? TriangleAlert : Clock}
        >
          {text}
        </StatusChip>
      )}
    </time>
  );
}
