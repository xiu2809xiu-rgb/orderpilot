import type { DraftOptions } from "@/components/form";
import type { ColumnKind, LineColumn, LineValue } from "./types";

let counter = 0;

/** A line's identity. Falls back where `crypto.randomUUID` is missing (plain HTTP). */
export function newLineId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  counter += 1;
  return `line-${Date.now().toString(36)}-${String(counter)}`;
}

/** A blank line, as Add line and Enter on the last cell make it. */
export function emptyLine(): LineValue {
  return {
    lineId: newLineId(),
    item: null,
    description: "",
    quantity: "",
    unitPrice: "",
    unit: "",
    availableStock: null,
  };
}

/**
 * The draft options a form with a lines grid passes to `useDraft`. Prices are
 * left out when the role may not see them (the API never sends one, so a value
 * there would be an accident), and so are the stock and the last price, which
 * are only true when the API said them: the page fills them again, or a line
 * that comes back says that they are not known. Rows are matched on `lineId`,
 * and a line added by hand comes back as a blank one with what was typed on it.
 * A grid that makes its lines with a `newLine` of its own passes that function
 * as `blankRow`.
 */
export function lineDraftOptions(
  name: string,
  priceMasked: boolean,
): Required<Pick<DraftOptions, "exclude" | "filled" | "rowKey" | "blankRow">> {
  return {
    rowKey: "lineId",
    exclude: priceMasked ? [`${name}.*.unitPrice`] : [],
    filled: [`${name}.*.availableStock`, `${name}.*.lastPrice`],
    blankRow: emptyLine,
  };
}

const DEFAULT_WIDTH: Record<ColumnKind, string> = {
  lineNo: "2.75rem",
  item: "minmax(0, 2fr)",
  description: "minmax(0, 2fr)",
  quantity: "5.5rem",
  unitPrice: "6.5rem",
  // One width for every row: a track that grew to each row's own amount would
  // push that row's other columns out of line with the rest. 9rem holds 17 characters.
  amount: "9rem",
  availability: "minmax(7rem, 1.2fr)",
  remove: "2.75rem",
};

// Between 640 and 768 px of the grid's own width (a tablet in landscape with
// the side menu open) the same columns fit in tighter tracks. Only the columns
// whose width is a default are tightened: a screen's own width is kept.
const COMPACT_WIDTH: Partial<Record<ColumnKind, string>> = {
  lineNo: "2.25rem",
  item: "minmax(0, 2fr)",
  description: "minmax(0, 1fr)",
  quantity: "5rem",
  unitPrice: "5.5rem",
  amount: "8rem",
  availability: "minmax(6.5rem, 1fr)",
};

/**
 * The `grid-template-columns` of the columns, for screens wide enough for a
 * grid. `compact` is the version for the narrower of the two grid widths, and
 * `reference` is for a grid that shows the last agreed price under the price.
 */
export function trackTemplate(
  columns: readonly LineColumn[],
  compact = false,
  reference = false,
): string {
  return columns
    .map((c) => {
      if (c.width) return c.width;
      // The last-price note sits under the price input and needs the room to
      // keep its amount and its date each on one line.
      if (reference && c.kind === "unitPrice") {
        return compact ? "7rem" : "8rem";
      }
      return (
        (compact ? COMPACT_WIDTH[c.kind] : undefined) ?? DEFAULT_WIDTH[c.kind]
      );
    })
    .join(" ");
}

const ENTRY_KINDS: readonly ColumnKind[] = [
  "item",
  "description",
  "quantity",
  "unitPrice",
];

/** The columns a person types in, in order. Enter, and the end of a line, use it. */
export function editableKinds(
  columns: readonly LineColumn[],
  options: { priceMasked: boolean },
): ColumnKind[] {
  return columns
    .filter(
      (c) =>
        ENTRY_KINDS.includes(c.kind) &&
        c.readOnly !== true &&
        !(c.kind === "unitPrice" && options.priceMasked),
    )
    .map((c) => c.kind);
}
