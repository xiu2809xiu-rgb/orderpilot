import type { DocumentListRow } from "@orderpilot/shared";
import { MaskedValue } from "@/components/common";
import { amountOf } from "./documentNames";

/** The total on the paper, in its own currency. A role that sees no prices gets the lock with its reason. */
export function DocumentAmount({ row }: { row: DocumentListRow }) {
  if (row.amount?.masked) {
    return <MaskedValue masked reason={row.amount.reason ?? "role"} />;
  }
  return amountOf(row);
}
