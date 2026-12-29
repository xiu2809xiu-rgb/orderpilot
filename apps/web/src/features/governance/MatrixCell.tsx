import { Check, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { TableCell } from "@/components/ui/table";
import type { MatrixRead200Data } from "@/lib/api/generated/model";
import { cn } from "@/lib/utils";

interface MatrixCellProps {
  /** What the switch grants, such as "Read orders for Warehouse". */
  name: string;
  granted: boolean;
  /** Why this cell never changes, if it does not. */
  lock: MatrixRead200Data["locked"][number] | undefined;
  canManage: boolean;
  busy: boolean;
  onToggle: (granted: boolean) => void;
}

/**
 * Whether a role holds a permission: a switch for whoever may change it. For
 * whoever only reads it is a tick or nothing, since a table full of switches
 * that do not move reads as broken (#730).
 */
export function MatrixCell({
  name,
  granted,
  lock,
  canManage,
  busy,
  onToggle,
}: MatrixCellProps) {
  const { t } = useTranslation("governance");
  return (
    <TableCell className="text-center pointer-coarse:h-11">
      <span className="relative inline-flex items-center">
        {canManage ? (
          <Switch
            checked={granted}
            disabled={busy || lock !== undefined}
            aria-label={name}
            onCheckedChange={onToggle}
          />
        ) : (
          <>
            {granted ? (
              <Check className="size-4 text-primary" aria-hidden="true" />
            ) : null}
            <span className="sr-only">
              {t(granted ? "matrix.yes" : "matrix.no")}
            </span>
          </>
        )}
        {lock ? (
          <span
            role="img"
            aria-label={t(`matrix.locked.${lock.kind}`, {
              reason: lock.reason,
            })}
            title={lock.reason}
            // Beside the tick or the switch without moving it, so that a
            // column keeps one line; alone it stands in their place.
            className={cn((canManage || granted) && "absolute left-full ml-1")}
          >
            <Lock
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
          </span>
        ) : null}
      </span>
    </TableCell>
  );
}
