import type { MasterDataOverdue } from "@orderpilot/shared";
import { StatusBadge } from "@/components/common";
import { DaysLate } from "./DaysLate";
import "./record.css";

/** How an order stands, in a record's list: how late and what is late, or its status. */
export function OrderState({
  status,
  overdue,
}: {
  status: string;
  overdue: MasterDataOverdue | null;
}) {
  if (!overdue) return <StatusBadge>{status}</StatusBadge>;
  return (
    <span className="rec-state">
      <DaysLate days={overdue.daysOverdue} />{" "}
      <span className="text-muted-foreground">{overdue.what}</span>
    </span>
  );
}
