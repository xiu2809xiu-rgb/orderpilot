import type { OrderMatchRow } from "@orderpilot/shared";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusChip } from "@/components/kit/StatusChip";
import { TableCell, TableRow } from "@/components/ui/table";
import { PossibleMatches } from "./PossibleMatches";

function Record({ no, name }: { no: string; name: string | null }) {
  return (
    <>
      <span className="numeral font-mono">{no}</span>
      {name ? (
        <span className="od-match-name text-muted-foreground">{name}</span>
      ) : null}
    </>
  );
}

/**
 * One row: what the order holds, the record that number matched, and the
 * look-alikes. The matched cell prints only `matchedNo` and `matchedName`, so a
 * look-alike can never stand there, whatever order the data comes in.
 */
export function MatchRow({ row }: { row: OrderMatchRow }) {
  const { t } = useTranslation("directions-orders");
  return (
    <TableRow>
      <TableCell>
        {row.kind === "customer"
          ? t("order.matches.customer")
          : t("order.matches.item", { line: row.lineNo ?? "" })}
      </TableCell>
      <TableCell>
        <Record no={row.printedNo} name={row.printedName} />
      </TableCell>
      <TableCell>
        {row.matchedNo ? (
          <Record no={row.matchedNo} name={row.matchedName} />
        ) : (
          <StatusChip kind="warning" icon={TriangleAlert}>
            {t("order.matches.noMatch")}
          </StatusChip>
        )}
      </TableCell>
      <TableCell>
        <PossibleMatches
          possible={row.possibleMatches}
          matchedNo={row.matchedNo}
        />
      </TableCell>
    </TableRow>
  );
}
