import { Clock, PackageMinus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusChip } from "@/components/kit/StatusChip";
import { JourneyRail } from "@/components/parts/JourneyRail";
import { formatQuantity } from "@/lib/format";
import { ageInDays, stageWordKey, type OrderRow } from "./orderRow";

/**
 * Where the order is, in Spectra's words, in three lines: the nine-dot rail,
 * where the window has room for it (`dots`); the stage's own words with how
 * old the order is, beside each other; and, under that, the late flag and,
 * for an order short on stock, the shortage, together. Late is a warning
 * chip, not a destructive one: red is kept for the Alerts column's own
 * exceptions, the one fact on a row that is actually a problem rather than
 * a date past due, so an overdue order with an open exception never shows
 * two red chips, only one amber and one red. When the Age column is already
 * on screen, with its own late flag, this one leaves its chip out too, the
 * same as it already leaves the shortage out against the Stock column. The
 * rail still colours its dot for the order's own step, whether or not the
 * chip shows: the rail and the Age column are never both on screen (the
 * rail only draws at `dots`'s 1440 px, which folds the Age column away
 * under the order's number). The open exceptions are not said here: the
 * Alerts column says them once, at the far right, so a row's count is
 * never said twice. An order the tracker does not know, such as a draft
 * entered here, has no journey yet and says so in words: entered here, it
 * is not in the order flow yet; a sample with no status was simply never
 * started.
 */
export function StageCell({
  row,
  today,
  dots,
  hideShortage = false,
  hideLate = false,
}: {
  row: OrderRow;
  today: string;
  dots: boolean;
  /** The Stock column is already on screen, so this cell says nothing more of the shortage. */
  hideShortage?: boolean;
  /** The Age column is already on screen, with the same late flag of its own. */
  hideLate?: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  const label = row.status?.label ?? row.workflowStatus ?? "";
  const days = ageInDays(row.orderDate, today);
  const late = row.overdue?.overdue === true ? row.overdue : null;
  // The rail's own dot still reads the order as late regardless of `hideLate`
  // (see the function's own comment: the two are never on screen together
  // anyway); only the chip, actually redundant then, is what this leaves out.
  const lateChip = late && !hideLate ? late : null;
  const shortage = row.shortage && !hideShortage ? row.shortage : null;
  return (
    <span className="od-stage">
      {row.step !== null && dots ? (
        <JourneyRail
          flow="sales"
          size="row"
          current={row.step}
          late={late !== null}
        />
      ) : null}
      <span className="od-stage-row">
        {row.step === null ? (
          <span className="od-stage-label text-muted-foreground">
            {label || t(stageWordKey(row))}
          </span>
        ) : (
          <span className="od-stage-label" title={label}>
            {label}
          </span>
        )}
        <span className="numeral od-stage-day">
          {t("cells.days", { count: days })}
        </span>
      </span>
      {lateChip || shortage ? (
        <span className="od-stage-flags">
          {lateChip ? (
            <span className="od-stage-late">
              <StatusChip kind="warning" icon={Clock}>
                {t("cells.late", { count: lateChip.daysOverdue })}
              </StatusChip>
            </span>
          ) : null}
          {shortage ? (
            <StatusChip kind="warning" icon={PackageMinus}>
              {t("cells.short", { quantity: formatQuantity(shortage.shortBy) })}
            </StatusChip>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
