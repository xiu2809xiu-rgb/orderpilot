import { ArrowDown, ArrowUp, ArrowUpDown, ChevronsUpDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SORT_IDS, type Sort, type SortId } from "./ordersQuery";

/** The column each sortable field is also known by, for the word this menu shows it by. */
const COLUMN_KEY: Readonly<Record<SortId, string>> = {
  orderNo: "columns.orderNo",
  customerName: "columns.customer",
  orderDate: "columns.orderDate",
  shipmentDate: "columns.shipDate",
  amount: "columns.value",
  step: "columns.stage",
  entry: "columns.entry",
};

/**
 * Sorts the list by a field whether or not that field's own column is on
 * screen. Held at and the ship date never draw as a column now, at any
 * width (`orderFit.ts` folds both under the order's number): this is the
 * only way left to sort by the ship date, the one sortable field among
 * them. Choosing the field already sorted cycles it the same way its own
 * header would, were it on screen: ascending, then descending, then off.
 */
export function SortMenu({
  sort,
  onSort,
  valueHidden,
}: {
  sort: Sort | null;
  onSort: (id: SortId) => void;
  /** The role may not see amounts, so Value is left off, the same rule its column's header follows. */
  valueHidden: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  const fields = SORT_IDS.filter((id) => id !== "amount" || !valueHidden);
  const activeLabel = sort ? t(COLUMN_KEY[sort.id]) : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="pointer-coarse:h-11">
          <ArrowUpDown aria-hidden="true" />
          {activeLabel
            ? t("toolbar.sortBy", { column: activeLabel })
            : t("toolbar.sort")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {fields.map((id) => {
          const direction = sort?.id === id ? sort.direction : null;
          const label = t(COLUMN_KEY[id]);
          const Icon =
            direction === "asc"
              ? ArrowUp
              : direction === "desc"
                ? ArrowDown
                : ChevronsUpDown;
          return (
            <DropdownMenuItem
              key={id}
              aria-label={
                direction === "asc"
                  ? t("toolbar.sortAscending", { column: label })
                  : direction === "desc"
                    ? t("toolbar.sortDescending", { column: label })
                    : label
              }
              onSelect={() => {
                onSort(id);
              }}
            >
              <Icon
                aria-hidden="true"
                className={direction ? undefined : "text-muted-foreground"}
              />
              {label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
