import type { SprRow } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { formatDay } from "@/lib/format";

type Standing = Pick<SprRow, "state" | "held" | "purchaseOrderNo">;

/** Whose move an SPR waits for and since when, or the purchase order it became. Null when there is neither. */
export function standingDetail(
  t: TFunction,
  { held, purchaseOrderNo }: Standing,
): string | null {
  return held
    ? t("heldSince", {
        team: t(`common:roles.${held.by}`),
        date: formatDay(held.since),
      })
    : purchaseOrderNo;
}

/** Where it stands in one line, for a file and for paper: "Ordered, PO-0033". */
export function standingInWords(t: TFunction, spr: Standing): string {
  return [t(`components:sprStates.${spr.state}`), standingDetail(t, spr)]
    .filter((words) => words !== null)
    .join(", ");
}
