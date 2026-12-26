/**
 * Which order was just submitted, so the page that opens for it can take focus
 * once. A mark is kept in memory and not in the router's history state, which a
 * browser keeps across a reload and a back button: a later visit, and a reload,
 * must not pull focus again.
 */
const FRESH_MS = 10_000;

let marked: { orderNo: string; at: number } | null = null;

/** Notes that this order has just been submitted, or just reloaded after a refused submit. */
export function markSubmittedFocus(orderNo: string): void {
  marked = { orderNo, at: Date.now() };
}

/** True once for the marked order, and only within ten seconds of the mark. */
export function takeSubmittedFocus(orderNo: string): boolean {
  const mark = marked;
  if (mark?.orderNo !== orderNo) return false;
  marked = null;
  return Date.now() - mark.at <= FRESH_MS;
}

/**
 * True while the order's mark is fresh, without taking it: the notice for an
 * order a team holds is drawn only straight after its submit, and the focus
 * is still taken once by `takeSubmittedFocus`.
 */
export function peekSubmittedFocus(orderNo: string): boolean {
  return marked?.orderNo === orderNo && Date.now() - marked.at <= FRESH_MS;
}
