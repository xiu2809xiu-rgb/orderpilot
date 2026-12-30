import { useTranslation } from "react-i18next";
import { announcementOf } from "./sparkWords";
import type { Turn } from "./sparkTurns";
import { useOpenOffers } from "./useOpenOffers";

/** What the panel's live region says: the result of the turn that has just arrived. */
export function useAnnouncement(
  turns: readonly Turn[],
  announced: number | null,
): string {
  const { t } = useTranslation("directions-spark");
  const offersOf = useOpenOffers();
  const said = turns.find((turn) => turn.id === announced);
  if (said === undefined) return "";
  return announcementOf(t, said, offersOf(said.answer?.opens ?? []));
}
