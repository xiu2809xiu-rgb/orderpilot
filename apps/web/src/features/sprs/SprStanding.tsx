import type { SprRow } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { SprStateChip } from "@/components/common";
import { standingDetail } from "./standingWords";

/** Where an SPR stands, and under it who holds it and since when, or the purchase order it became. */
export function SprStanding({ spr }: { spr: SprRow }) {
  const { t } = useTranslation(["sprs", "common"]);
  const detail = standingDetail(t, spr);
  return (
    <span className="flex flex-col items-start gap-0.5">
      <SprStateChip state={spr.state} />
      {detail === null ? null : (
        <span className="text-xs text-muted-foreground tabular-nums">
          {detail}
        </span>
      )}
    </span>
  );
}
