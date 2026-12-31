import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorPanel, PermissionDenied } from "../states";
import { usePrimaryActionStore } from "../primaryAction";
import { DataTableRow } from "./DataTableRow";
import { LoadingRows } from "./LoadingRows";
import type {
  DataTableColumn,
  RowActionsColumn,
  TableSelection,
} from "./types";

export type TableStatus = "ready" | "loading" | "error" | "forbidden";

interface DataTableBodyProps<Row> {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  onRowClick?: ((row: Row) => void) | undefined;
  rowHref?: ((row: Row) => string | undefined) | undefined;
  status: TableStatus;
  pageSize: number;
  error?: unknown;
  onRetry?: () => void;
  /** Shown when the table is empty and no search or filter is set. */
  empty?: { title?: string; description?: string; action?: ReactNode };
  filtered: boolean;
  onClearFilters: () => void;
  selection?: TableSelection<Row> | undefined;
  rowActions?: RowActionsColumn<Row> | undefined;
}

/** One cell-wide row that holds a state message in place of the data, in view however wide the columns are. */
function StateRow({ span, children }: { span: number; children: ReactNode }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={span} className="p-0 whitespace-normal">
        <div className="dt-state">{children}</div>
      </TableCell>
    </TableRow>
  );
}

/** The rows, or the state that stands in for them. */
export function DataTableBody<Row>({
  columns,
  rows,
  rowKey,
  onRowClick,
  rowHref,
  status,
  pageSize,
  error,
  onRetry,
  empty,
  filtered,
  onClearFilters,
  selection,
  rowActions,
}: DataTableBodyProps<Row>) {
  const { t } = useTranslation("components");
  const span =
    Math.max(1, columns.length) + (selection ? 1 : 0) + (rowActions ? 1 : 0);
  // An empty list offers its page's primary action ("New order") as the next
  // step, as a secondary button: the header's is the view's one primary.
  const primary = usePrimaryActionStore((state) => state.current);
  const PrimaryIcon = primary?.icon ?? Plus;
  const primaryButton =
    primary && !primary.disabled ? (
      <Button variant="outline" onClick={primary.run}>
        <PrimaryIcon aria-hidden="true" />
        {primary.label}
      </Button>
    ) : undefined;

  if (status === "loading") {
    return (
      <LoadingRows
        columns={columns}
        count={Math.min(pageSize, 8)}
        selectable={selection !== undefined}
        withActions={rowActions !== undefined}
      />
    );
  }
  if (status === "error") {
    return (
      <TableBody>
        <StateRow span={span}>
          <ErrorPanel error={error} onRetry={onRetry} />
        </StateRow>
      </TableBody>
    );
  }
  if (status === "forbidden") {
    return (
      <TableBody>
        <StateRow span={span}>
          <PermissionDenied />
        </StateRow>
      </TableBody>
    );
  }
  if (rows.length === 0) {
    return (
      <TableBody>
        <StateRow span={span}>
          {filtered ? (
            <EmptyState
              title={t("states.noMatchesTitle")}
              description={t("states.noMatchesDescription")}
              action={
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="text-sm text-primary underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  {t("states.clearFilters")}
                </button>
              }
            />
          ) : (
            <EmptyState {...empty} action={empty?.action ?? primaryButton} />
          )}
        </StateRow>
      </TableBody>
    );
  }
  return (
    <TableBody>
      {rows.map((row) => (
        <DataTableRow
          key={rowKey(row)}
          row={row}
          columns={columns}
          onRowClick={onRowClick}
          rowHref={rowHref}
          selection={selection}
          rowActions={rowActions}
        />
      ))}
    </TableBody>
  );
}
