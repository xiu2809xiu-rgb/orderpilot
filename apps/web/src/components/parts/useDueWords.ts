import { useTranslation } from "react-i18next";
import { calendarDaysBetween } from "@/lib/format";
import {
  timerParts,
  type TimerTone,
} from "../../features/directions/data/timer";
import { useNow } from "./useNow";

/**
 * How far a task is from its due time, in words: "Due in 3 h", "2 days late",
 * counted in calendar days, with the tone it is said in. The words carry the
 * meaning, so a caller may leave the colour out. `now` pins the clock, for a
 * picture or a test; otherwise the time moves on by itself.
 */
export function useDueWords(
  due: Date | string,
  now?: Date,
): { text: string; tone: TimerTone; dueAt: Date } {
  const { t } = useTranslation("directions-parts");
  const current = useNow(now);
  const dueAt = typeof due === "string" ? new Date(due) : due;
  const sums = timerParts(dueAt, current);
  // Days late are calendar days in Singapore, as the order and tracker pages
  // count them; elapsed whole days would read one less here. Hours stay.
  const parts =
    sums.late && sums.unit === "days"
      ? { ...sums, amount: calendarDaysBetween(dueAt, current) }
      : sums;
  const key =
    parts.unit === "now"
      ? parts.late
        ? "lateNow"
        : "now"
      : `${parts.late ? "late" : "due"}${parts.unit[0]?.toUpperCase() ?? ""}${parts.unit.slice(1)}`;
  return {
    text: t(`timer.${key}`, { count: parts.amount }),
    tone: parts.tone,
    dueAt,
  };
}
