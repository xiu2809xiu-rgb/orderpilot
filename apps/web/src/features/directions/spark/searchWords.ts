import type { DocumentSearch } from "@orderpilot/shared";
import { formatDay } from "@/lib/format";
import type { Translate } from "@/lib/translate";

const MONTH = new Intl.DateTimeFormat("en-SG", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** The last day of the month that a day is in: "2026-02-28" for any day of that February. */
function lastOfItsMonth(day: string): string {
  const [year = 0, month = 1] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/** "December 2026", "14 Dec 2026", "1 Dec 2026 to 5 Dec 2026", or the one end that was asked for. */
function datesOf(
  t: Translate,
  { documentDateFrom: from, documentDateTo: to }: DocumentSearch,
): string | null {
  if (from === undefined) {
    return to === undefined ? null : t("found.upTo", { day: formatDay(to) });
  }
  if (to === undefined) return t("found.since", { day: formatDay(from) });
  if (from === to) return formatDay(from);
  return from.endsWith("-01") && to === lastOfItsMonth(from)
    ? MONTH.format(new Date(from))
    : t("found.between", { from: formatDay(from), to: formatDay(to) });
}

/**
 * What one search was for, in the words that the Documents page has for the same
 * filters: "Packing list, PO 4500123". The app writes it from the search itself,
 * so no model can change it.
 */
export function searchWords(t: Translate, asked: DocumentSearch): string {
  const { type, search, state } = asked;
  const words = [
    type === undefined ? null : t(`documents:types.${type}`),
    search,
    state === undefined ? null : t(`documents:states.${state}`),
    datesOf(t, asked),
  ].filter(Boolean);
  return words.length === 0 ? t("found.newest") : words.join(", ");
}
