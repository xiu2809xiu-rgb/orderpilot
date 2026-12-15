import { foldedAt, type Fit } from "./orderFit";

/**
 * Widths in pixels. Each width is the widest content of its column plus a
 * little padding, and a few pixels to spare, because text is a pixel or two
 * wider in Chromium on Linux than on Windows. The order column keeps its
 * own short number ("SO-0024") on the one line; a number entered here is
 * longer ("SO-20261115-0012") and wraps at its own hyphens instead (see
 * `.od-order-no`, orders.css), rather than widen every row to fit a case
 * most rows do not have. The PO number "PO-BD-4317" is 94 px; the alerts
 * cell holds the "1 exception" chip (120 px), with its own left padding so
 * the amount beside it is never jammed against it. The stage column is wide
 * enough for an ordinary status ("Proforma invoice to send") on the one
 * line; Spectra's rare longest words ("Packing list differs from the PO")
 * wrap to a second line rather than widen every row's gap before Held at to
 * fit a case most rows do not have. The held-at column is wide enough for
 * the longest role name ("Management approver") on its own one line. The
 * customer column is wide enough to hold a full company name without
 * cutting it mid-word: a name longer than that wraps onto a second line
 * instead, and its customer number sits under it; the full name is still
 * its tooltip. These widths are the default columns' own, measured in a
 * real browser, not jsdom: at 1366 and 1440 they add up to 1048 and 1122 px,
 * the room each leaves beside the panel, once `orderFit` folds held at and
 * the ship date under the number there too (`dots` and `full`); at 1100
 * (`mid`) and 820 (`small`, touch or not) orderFit folds more besides, and
 * MID_WIDTH below trims the customer column a little further, so none of
 * the five needs a sideways scroll either (orderWidths.test.ts adds up
 * `tableWidth`'s own figure at each fit; a real browser's own measurement,
 * at the same four widths, is in the pull request's evidence). The
 * checkboxes and the row menu stay pinned to their edges while the table
 * scrolls sideways regardless (orders.css); only the order column, between
 * them, gives that up (its own comment there says why).
 */
export const WIDTH: Readonly<Record<string, number>> = {
  select: 32,
  orderNo: 108,
  externalDocumentNo: 106,
  customerName: 196,
  step: 250,
  heldAt: 172,
  age: 92,
  shipmentDate: 96,
  amount: 136,
  docs: 144,
  stock: 132,
  orderDate: 100,
  entry: 96,
  source: 100,
  actions: 42,
};

/** With facts under the number the column is a little wider, so a PO number or a value does not wrap to a word a line. */
export const ORDER_WITH_FACTS = 132;

/**
 * On a touch screen the checkbox and the row menu are 44 px buttons, and
 * orders.css drops their cells' padding to match. Their columns must be
 * that wide too, or the cells clip the buttons. The customer column gives
 * up the difference, so the default columns still fit every width a touch
 * screen uses them at, the same as a mouse does.
 */
export const TOUCH = "(pointer: coarse)";
export const TOUCH_WIDTH: Readonly<Record<string, number>> = {
  select: 44,
  customerName: 188,
  actions: 45,
};

/**
 * At 1100 px (`mid`) the customer column gives up a little more, 20 px: the
 * one width the folded columns above do not close the gap for. The name
 * still has its tooltip when it is cut, as it does at every other width.
 */
export const MID_WIDTH: Readonly<Record<string, number>> = {
  customerName: 176,
};

/**
 * One column's width, at this fit and this pointer: the order column widens
 * for the facts folded under its number (`ORDER_WITH_FACTS`, whenever this
 * fit folds anything at all); failing that, the customer column's own
 * narrower width at `mid` (`MID_WIDTH`) or on a touch screen (`TOUCH_WIDTH`);
 * failing that, the column's entry in `WIDTH`; and 120 px for one this
 * table has never measured.
 */
export function widthOf(id: string, fit: Fit, touch: boolean): number {
  return id === "orderNo" && foldedAt(fit).length > 0
    ? ORDER_WITH_FACTS
    : ((fit === "mid" ? MID_WIDTH[id] : undefined) ??
        (touch ? TOUCH_WIDTH[id] : undefined) ??
        WIDTH[id] ??
        120);
}

/**
 * The table's own minimum width at this fit: the select and the row-menu
 * columns, and every column id given, added up. OrdersTable.tsx sets this
 * as the table's `minWidth`, so a container narrower than it scrolls
 * sideways instead of crushing a column under what `WIDTH` says it needs.
 */
export function tableWidth(
  columnIds: readonly string[],
  fit: Fit,
  touch: boolean,
): number {
  return ["select", ...columnIds, "actions"].reduce(
    (sum, id) => sum + widthOf(id, fit, touch),
    0,
  );
}
