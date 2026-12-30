import { useTranslation } from "react-i18next";
import { ScrollRegion } from "@/components/common";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MatrixRead200Data } from "@/lib/api/generated/model";
import { MatrixCell } from "./MatrixCell";

type Role = MatrixRead200Data["roles"][number]["role"];
type Permission = MatrixRead200Data["permissions"][number];

// The solid background of a pinned cell comes from the shared .dt-table rules,
// so what scrolls under the first column never shows through.
const ROW_HEAD =
  "sticky left-0 z-10 w-56 min-w-56 font-normal whitespace-normal";

interface MatrixTableProps {
  matrix: MatrixRead200Data;
  canManage: boolean;
  busy: boolean;
  onToggle: (role: Role, permission: Permission, granted: boolean) => void;
}

/**
 * Permissions down the side, roles across the top, one cell for each pair. The
 * stored data scope is not shown: no list reads it yet, and a control that
 * changes nothing reads as broken (#268, ADR 0065).
 */
export function MatrixTable({
  matrix,
  canManage,
  busy,
  onToggle,
}: MatrixTableProps) {
  const { t } = useTranslation("governance");
  const { t: tc } = useTranslation();
  return (
    <div className="space-y-s1">
      <p className="text-xs text-muted-foreground">{t("matrix.scrollHint")}</p>
      <ScrollRegion label={t("matrix.tableLabel")}>
        <Table className="dt-table" aria-label={t("matrix.tableLabel")}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="sticky left-0 z-10">
                {t("matrix.permission")}
              </TableHead>
              {matrix.roles.map(({ role }) => (
                <TableHead key={role} scope="col" className="text-center">
                  {tc(`roles.${role}`)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {matrix.permissions.map((permission) => (
              <TableRow key={permission}>
                <TableHead scope="row" className={ROW_HEAD}>
                  {t(`permissions.${permission}`)}
                  <span className="block font-mono text-xs text-muted-foreground">
                    {permission}
                  </span>
                </TableHead>
                {matrix.roles.map(({ role, permissions }) => (
                  <MatrixCell
                    key={role}
                    name={t("matrix.cell", {
                      permission: t(`permissions.${permission}`),
                      role: tc(`roles.${role}`),
                    })}
                    granted={permissions.includes(permission)}
                    lock={matrix.locked.find(
                      (cell) =>
                        cell.role === role && cell.permission === permission,
                    )}
                    canManage={canManage}
                    busy={busy}
                    onToggle={(granted) => {
                      onToggle(role, permission, granted);
                    }}
                  />
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollRegion>
    </div>
  );
}
