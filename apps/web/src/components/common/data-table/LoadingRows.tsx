import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { BlockLines } from "../BlockLines";
import {
  absorbedOnPhone,
  ACTIONS_CELL,
  cellClass,
  SELECT_CELL,
  SUMMARY_COLUMNS,
} from "./cells";
import { firstSticky } from "./DataTableHead";
import { alignsEnd, type DataTableColumn } from "./types";

interface LoadingRowsProps<Row> {
  columns: readonly DataTableColumn<Row>[];
  count: number;
  selectable: boolean;
  withActions: boolean;
}

/** On a phone the next columns stand under the first cell, a line each: mostly a name and a badge. */
const UNDER = [
  "-mt-0.5 h-4 w-40 md:hidden",
  "h-6 w-18 rounded-(--radius-pill) md:hidden",
];

/**
 * One cell of a row that is on its way: a block, or what its column says. The
 * first cell holds a record's link, which is 44 px high for a finger.
 */
function LoadingCell<Row>({
  columns,
  position,
}: {
  columns: readonly DataTableColumn<Row>[];
  position: number;
}) {
  const column = columns[position];
  if (!column) return null;
  if (column.placeholder !== undefined) return column.placeholder;
  if (position > 0) {
    return (
      <Skeleton
        still
        aria-hidden="true"
        className={cn("h-5", alignsEnd(column) ? "ml-auto w-16" : "w-3/4")}
      />
    );
  }
  const under = columns
    .slice(1, 1 + SUMMARY_COLUMNS)
    .flatMap(({ placeholder }, index) =>
      placeholder === null ? [] : (UNDER[index] ?? []),
    );
  return (
    <BlockLines
      lines={["h-5 w-3/4 max-md:w-16 pointer-coarse:my-3", ...under]}
    />
  );
}

/**
 * The rows of a table while they are on their way. Their cells have the sides
 * and the height of the real ones, so that the rows take their places and
 * nothing jumps. They do not pulse: a table is never animated while in use.
 */
export function LoadingRows<Row>({
  columns,
  count,
  selectable,
  withActions,
}: LoadingRowsProps<Row>) {
  const first = firstSticky(selectable);
  return (
    <TableBody>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={index} className="group/row hover:bg-transparent">
          {selectable ? <TableCell className={SELECT_CELL} /> : null}
          {columns.map((column, position) => (
            <TableCell
              key={column.id}
              className={cn(
                cellClass(column, position === 0 ? first : "none"),
                // The same columns the head and the rows drop on a phone.
                absorbedOnPhone(position) && "max-md:hidden",
              )}
            >
              <LoadingCell columns={columns} position={position} />
            </TableCell>
          ))}
          {withActions ? (
            <TableCell className={ACTIONS_CELL}>
              {/* As wide as the button of a row's menu. */}
              <div className="size-8 pointer-coarse:size-11" />
            </TableCell>
          ) : null}
        </TableRow>
      ))}
    </TableBody>
  );
}
