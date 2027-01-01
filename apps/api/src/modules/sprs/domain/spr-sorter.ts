import {
  SPR_STATES,
  compareDecimal,
  type SprQuery,
  type SprRow,
  type SprSortColumn,
} from "@orderpilot/shared";

type Compare = (a: SprRow, b: SprRow) => number;

// One collator for every pair: `localeCompare` with options makes a new one each time.
const { compare: text } = new Intl.Collator("en", { numeric: true });

/** Both are UTC moments of one width, so the order of the text is the order of time. */
const time = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const byState: Compare = (a, b) =>
  SPR_STATES.indexOf(a.state) - SPR_STATES.indexOf(b.state);

/** One without a day comes after every one that has one: nobody waits for it yet. */
const byNeed: Compare = (a, b) =>
  text(a.needBy ?? "9999-12-31", b.needBy ?? "9999-12-31");

/** One that nobody asked for yet comes before every one that somebody did. */
const byRequest: Compare = (a, b) =>
  time(a.requestedAt ?? "", b.requestedAt ?? "");

/**
 * The order of the list until a person sorts it: what waits for somebody comes
 * first, the one that has waited longest on top. What waits for nobody follows,
 * the approved before the ordered, the newest first. The number breaks a tie,
 * so paging never repeats a row.
 */
const byWaiting: Compare = (a, b) => {
  if (a.held && b.held)
    return time(a.held.since, b.held.since) || text(a.recordNo, b.recordNo);
  if (a.held || b.held) return a.held ? -1 : 1;
  return byState(a, b) || byRequest(b, a) || text(a.recordNo, b.recordNo);
};

const COMPARE: Readonly<Record<SprSortColumn, Compare>> = {
  recordNo: (a, b) => text(a.recordNo, b.recordNo),
  item: (a, b) =>
    text(a.item.description ?? "", b.item.description ?? "") ||
    text(a.item.no, b.item.no),
  state: byState,
  quantity: (a, b) => compareDecimal(a.quantity, b.quantity),
  // An amount that the role may not see is the same nothing in every row, so its order tells nothing.
  amount: (a, b) =>
    compareDecimal(a.amount.value ?? "0", b.amount.value ?? "0"),
  needBy: byNeed,
  vendor: (a, b) =>
    text(a.vendor.name ?? "", b.vendor.name ?? "") ||
    text(a.vendor.no, b.vendor.no),
  requestedAt: byRequest,
};

/** Sorts the rows. The ones with the same value in the column stay in the list's own order. */
export function sortSprs(
  rows: readonly SprRow[],
  { sort, direction }: Pick<SprQuery, "sort" | "direction">,
): SprRow[] {
  if (!sort) return rows.toSorted(byWaiting);
  const sign = direction === "desc" ? -1 : 1;
  return rows.toSorted((a, b) => sign * COMPARE[sort](a, b) || byWaiting(a, b));
}
