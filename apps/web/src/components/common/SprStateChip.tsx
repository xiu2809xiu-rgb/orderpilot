import { useTranslation } from "react-i18next";
import type { SprState } from "@orderpilot/shared";
import { StatusChip, type StatusFamily } from "./StatusChip";

const FAMILIES: Record<SprState, StatusFamily> = {
  // OrderPilot's own proposal: nobody has asked for anything yet.
  suggested: "draft",
  "with-approvers": "waiting",
  rejected: "blocked",
  approved: "ready",
  ordered: "done",
};

/**
 * Where an SPR stands, the same on every screen that shows one. The SPR list
 * and the pages of master data both do, and one feature takes nothing from
 * another.
 */
export function SprStateChip({ state }: { state: SprState }) {
  const { t } = useTranslation("components");
  return (
    <StatusChip family={FAMILIES[state]}>{t(`sprStates.${state}`)}</StatusChip>
  );
}
