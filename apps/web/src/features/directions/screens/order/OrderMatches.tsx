import { Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  ErrorPanel,
  PermissionDenied,
  ScrollRegion,
} from "@/components/common";
import { EmptyState } from "@/components/parts/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useOrdersMatches } from "@/lib/api/generated/endpoints/orders/orders";
import { isForbidden } from "@/lib/query-status";
import { MatchRow } from "./MatchRow";

const COLUMNS = ["kind", "onOrder", "matched", "possible"] as const;

/**
 * The customer and each item of an order with the Business Central record the
 * number matched, and look-alikes with another number beside it as "possible".
 * It asks for itself, so a failure here leaves the checks above it as they are.
 * A lookup is not a pass or a fail: it adds nothing to the tab's count or tone.
 */
export function OrderMatches({ orderNo }: { orderNo: string }) {
  const { t } = useTranslation("directions-orders");
  const query = useOrdersMatches(orderNo);
  const rows = query.data?.data.rows ?? [];
  return (
    <section className="od-order-matches" aria-labelledby="od-order-matches">
      <h3 id="od-order-matches" className="fs-14 font-semibold">
        {t("order.matches.title")}
      </h3>
      <p className="od-order-matches-note text-muted-foreground">
        {t("order.matches.description")}
      </p>
      {query.isPending ? (
        <div role="status" aria-busy="true" className="od-order-matches-skel">
          <span className="sr-only">{t("order.matches.loading")}</span>
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} still className="h-10" aria-hidden="true" />
          ))}
        </div>
      ) : isForbidden(query.error) ? (
        <PermissionDenied description={t("order.matches.deniedBody")} />
      ) : query.isError ? (
        <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Link2}
          title={t("order.matches.emptyTitle")}
          description={t("order.matches.emptyBody")}
        />
      ) : (
        <ScrollRegion label={t("order.matches.region")}>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {COLUMNS.map((column) => (
                  <TableHead key={column} scope="col">
                    {t(`order.matches.${column}`)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <MatchRow
                  key={`${row.kind}-${String(row.lineNo ?? 0)}`}
                  row={row}
                />
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
      )}
    </section>
  );
}
