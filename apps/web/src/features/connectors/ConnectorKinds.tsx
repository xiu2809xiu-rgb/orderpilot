import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { ConnectorKind } from "@orderpilot/shared";
import { ScrollRegion } from "@/components/common";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * Which records come through the connector and which are still OrderPilot's
 * own synthetic data, so the hybrid is plain on the page.
 */
export function ConnectorKinds({ kinds }: { kinds: readonly ConnectorKind[] }) {
  const { t } = useTranslation("connectors");
  const captionId = useId();
  return (
    <ScrollRegion label={t("kinds.scroll")}>
      <Table aria-labelledby={captionId}>
        <caption id={captionId} className="sr-only">
          {t("kinds.caption")}
        </caption>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>{t("kinds.kind")}</TableHead>
            <TableHead>{t("kinds.owner")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {kinds.map((row) => (
            <TableRow key={row.kind} className="hover:bg-transparent">
              <TableCell className="font-medium">
                {t(`kinds.names.${row.kind}`, { defaultValue: row.kind })}
              </TableCell>
              <TableCell>{t(`kinds.owners.${row.owner}`)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollRegion>
  );
}
