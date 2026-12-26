import { compareDecimal, type StockCheckLine } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatQuantity } from "./format";

/**
 * The order's lines as the product manager judges the stock check: each item
 * and what it asks for beside Business Central's available stock. A line with
 * less available says so in words, not only in colour. It only informs: the
 * answer stays the product manager's.
 */
export function StockCheckLines({
  lines,
}: {
  lines: readonly StockCheckLine[];
}) {
  const { t } = useTranslation("workflows");
  return (
    <Table>
      <caption className="sr-only">{t("stockCheck.lines.caption")}</caption>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col">{t("stockCheck.lines.item")}</TableHead>
          <TableHead scope="col" className="text-right">
            {t("stockCheck.lines.ordered")}
          </TableHead>
          <TableHead scope="col" className="text-right">
            {t("stockCheck.lines.available")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((line) => {
          const less =
            line.availableStock !== null &&
            compareDecimal(line.availableStock, line.quantity) < 0;
          return (
            <TableRow key={line.lineNo}>
              <TableCell>
                <span className="block">{line.description}</span>
                <span
                  data-numeric
                  className="block font-mono text-sm text-muted-foreground"
                >
                  {line.itemNo}
                </span>
              </TableCell>
              <TableCell data-numeric className="text-right">
                {formatQuantity(line.quantity)}
              </TableCell>
              <TableCell data-numeric className="text-right">
                {line.availableStock === null ? (
                  <span className="text-muted-foreground">
                    {t("stockCheck.lines.unknown")}
                  </span>
                ) : (
                  <>
                    {formatQuantity(line.availableStock)}
                    {less ? (
                      <span className="block text-sm text-warning">
                        {t("stockCheck.lines.less")}
                      </span>
                    ) : null}
                  </>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
