import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { StandIn } from "../StandIn";
import { headClass, type Sticky } from "./cells";
import { alignsEnd, type DataTableColumn, type TableSort } from "./types";

interface SortHeaderProps<Row> {
  column: DataTableColumn<Row>;
  sort: TableSort | null;
  onSort: (columnId: string) => void;
  /** The first column stays in view when the table scrolls sideways. */
  first?: Sticky | boolean;
  /**
   * A grey block stands for the heading: the rows, which decide how wide the
   * column is, are on their way, and the words would move when they come.
   */
  waiting?: boolean;
  className?: string | undefined;
}

/**
 * A column heading. A sortable one holds a button, and the heading carries
 * `aria-sort`, so a screen reader says "Customer, column header, sorted
 * ascending, button". It does not sort anything itself: it asks the page.
 */
export function SortHeader<Row>({
  column,
  sort,
  onSort,
  first = false,
  waiting = false,
  className,
}: SortHeaderProps<Row>) {
  const { t } = useTranslation("components");
  const active = sort?.columnId === column.id ? sort.direction : null;
  const ariaSort = active
    ? active === "asc"
      ? "ascending"
      : "descending"
    : column.sortable
      ? "none"
      : undefined;
  if (waiting) {
    return (
      <TableHead
        scope="col"
        className={cn(headClass(column, first), className)}
      >
        <span className="sr-only">{column.header}</span>
        <StandIn className={cn("leading-4", alignsEnd(column) && "ml-auto")}>
          {column.header}
        </StandIn>
      </TableHead>
    );
  }
  const Icon =
    active === "asc" ? ArrowUp : active === "desc" ? ArrowDown : ChevronsUpDown;

  return (
    <TableHead
      scope="col"
      aria-sort={ariaSort}
      className={cn(headClass(column, first), className)}
    >
      {column.headerContent ??
        (column.sortable ? (
          <button
            type="button"
            onClick={() => {
              onSort(column.id);
            }}
            title={t("table.sortBy", { column: column.header })}
            className={cn(
              "-mx-1 inline-flex items-center gap-1 rounded-sm px-1 py-0.5 font-medium hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11",
              alignsEnd(column) && "flex-row-reverse",
            )}
          >
            {column.header}
            <Icon
              className={cn("size-3.5", !active && "text-muted-foreground")}
              aria-hidden="true"
            />
          </button>
        ) : (
          column.header
        ))}
    </TableHead>
  );
}
