import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollRegion, type ColumnKind } from "@/components/common";
import {
  cellClass,
  headClass,
  PHONE,
} from "@/components/common/data-table/cells";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMediaQuery } from "@/lib/useMediaQuery";
import "./record.css";

export interface RecordColumn<Row> {
  id: string;
  header: string;
  /**
   * Replaces the plain header text, for a head that carries a control, such as
   * why its amounts are hidden. `header` still names the column. On a phone
   * the head of a column that is left out stands under the rows.
   */
  headerContent?: ReactNode;
  cell: (row: Row) => ReactNode;
  kind?: ColumnKind;
  /** Lets a sentence wrap instead of pushing the table wider than its card. */
  wrap?: boolean;
  /**
   * What a phone does with the column, so that the table fits it: draws the
   * cell under the row's first one, or leaves it out. A cell that goes under
   * has to make sense without its header. What is left out has to stand on the
   * page that the row's first cell leads to, or in the table's `phoneText`.
   */
  phone?: "under" | "hidden";
}

export interface RecordTableProps<Row> {
  caption: string;
  columns: readonly RecordColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /**
   * One quiet line under a row's first cell on a phone, for rows that lead to
   * no page of their own: it says what the columns that are left out say.
   */
  phoneText?: (row: Row) => string;
  /** Says that there are no rows, and what that means. Left out where the table is drawn only with rows. */
  emptyText?: string;
}

/**
 * A short list inside a record's page, with the same dense cells as the data
 * table but no toolbar: everything it has is on screen. On a phone the columns
 * that say so step back. What is still too wide scrolls inside its own box,
 * with the first column kept in view.
 */
export function RecordTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  phoneText,
  emptyText,
}: RecordTableProps<Row>) {
  const { t } = useTranslation("master-data");
  const captionId = useId();
  const phone = useMediaQuery(PHONE);
  if (rows.length === 0) return <p className="rec-quiet">{emptyText}</p>;
  const stacked = phone && columns.some((column) => column.phone);
  const shown = stacked ? columns.filter((column) => !column.phone) : columns;
  const under = stacked
    ? columns.filter((column) => column.phone === "under")
    : [];
  const leftOut = stacked
    ? columns.filter((column) => column.phone === "hidden")
    : [];
  const line = stacked ? phoneText : undefined;
  const hasMore = under.length > 0 || line !== undefined;
  // A table that fits has nothing to scroll past its first column.
  const kept = (position: number) => position === 0 && !stacked;
  return (
    <ScrollRegion label={t("table.scroll", { name: caption })}>
      <Table
        aria-labelledby={captionId}
        className="rec-table"
        data-stacked={hasMore || undefined}
      >
        <caption id={captionId} className="sr-only">
          {caption}
        </caption>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {shown.map((column, position) => (
              <TableHead
                key={column.id}
                className={headClass(column, kept(position))}
              >
                {column.headerContent ?? column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={rowKey(row)}
              className="group/row hover:bg-transparent"
            >
              {shown.map((column, position) => (
                <TableCell
                  key={column.id}
                  className={cellClass(column, kept(position))}
                >
                  {column.cell(row)}
                  {position === 0 && hasMore ? (
                    <div className="rec-under">
                      {under.map((below) => (
                        <div key={below.id}>{below.cell(row)}</div>
                      ))}
                      {line ? (
                        <p className="rec-under-line">{line(row)}</p>
                      ) : null}
                    </div>
                  ) : null}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {leftOut.map(({ id, headerContent }) =>
        headerContent ? (
          <div key={id} className="rec-left-out">
            {headerContent}
          </div>
        ) : null,
      )}
    </ScrollRegion>
  );
}
