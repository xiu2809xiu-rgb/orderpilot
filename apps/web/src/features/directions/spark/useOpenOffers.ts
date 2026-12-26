import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { sparkPlaceNeeds, type SparkPlace } from "@orderpilot/shared";
import { useUploadEntry } from "@/app/shell/demoParts";
import { hasPermission, useSessionStore } from "@/stores/session";
import { onUploadPage, placeAddress, placeWords } from "./sparkPlaces";

/** One place an answer offers, as this session can use it. */
export interface OpenOffer {
  /** What it is called: "order SO-0001, Checks". */
  what: string;
  /** Where its button goes, or null when this session cannot open it. */
  to: string | null;
}

/**
 * The server offered each place to the person it asked for. A reopened answer,
 * or a session without the demo parts, may not reach one: it gets words and no
 * button that leads to a refusal or a missing page.
 */
export function useOpenOffers() {
  const { t } = useTranslation("directions-spark");
  const session = useSessionStore((state) => state.session);
  const uploadPage = useUploadEntry();
  return useCallback(
    (places: readonly SparkPlace[]): OpenOffer[] =>
      places.map((place) => {
        const can =
          session !== null &&
          sparkPlaceNeeds(place).every((one) => hasPermission(session, one)) &&
          (uploadPage || !onUploadPage(place.place));
        return {
          what: placeWords(t, place),
          to: can ? placeAddress(place) : null,
        };
      }),
    [t, session, uploadPage],
  );
}
