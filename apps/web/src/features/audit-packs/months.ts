import { singaporeDate } from "@orderpilot/shared";
import type { MenuOption } from "@/components/common/SelectMenu";

/** This month and the two years before it: auditors ask about the year that has ended. */
const MONTHS_OFFERED = 25;

const IN_WORDS = new Intl.DateTimeFormat("en-SG", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** The months a pack can be made of, the newest first, by the calendar in Singapore. */
export function monthsToPack(now: Date): readonly MenuOption[] {
  const [year = 0, month = 1] = singaporeDate(now).split("-").map(Number);
  return Array.from({ length: MONTHS_OFFERED }, (_, back) => {
    const first = new Date(Date.UTC(year, month - 1 - back, 1));
    return {
      value: first.toISOString().slice(0, "2026-12".length),
      label: IN_WORDS.format(first),
    };
  });
}
