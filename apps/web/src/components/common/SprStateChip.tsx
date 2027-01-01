import { useTranslation } from "react-i18next";
import type { SprState } from "@orderpilot/shared";
import { StatusChip, type StatusFamily } from "./StatusChip";

const FAMILIES: Record<SprState, StatusFamily> = {
  draft: "draft",
  // OrderPilot's own proposal: nobody has asked for anything yet.
  suggested: "draft",
  "with-approvers": "waiting",
  rejected: "blocked",
  approved: "ready",
  ordered: "done",
  void: "done",
};

/** Where an SPR stands, in the same words and colours in the SPR list and on an item's page. */
export function SprStateChip({ state }: { state: SprState }) {
  const { t } = useTranslation("components");
  return (
    <StatusChip family={FAMILIES[state]}>{t(`sprStates.${state}`)}</StatusChip>
  );
}
