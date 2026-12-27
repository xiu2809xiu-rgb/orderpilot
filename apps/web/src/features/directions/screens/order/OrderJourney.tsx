import { useTranslation } from "react-i18next";
import { ScrollRegion } from "@/components/common";
import { JourneyRail } from "@/components/parts/JourneyRail";
import type { Journey } from "./journeyModel";
import { journeyDetails } from "./journeyText";
import type { RailTone } from "./orderTone";

/**
 * The nine steps of an order as the rail of its own page, each with its state
 * in words and the line the data supports: who and when for a done step, the
 * wait against the usual time for the current one, the expected day for a
 * later one. The rail is nine columns wide, so on a phone it scrolls in a box a
 * keyboard can reach, drawn with no frame of its own. It is coloured by the
 * order's health. The panel beside the list has a line of its own
 * (orders/peek/StepLine.tsx), which fits where this one cannot.
 */
export function OrderJourney({
  journey,
  tone,
}: {
  journey: Journey;
  tone: RailTone;
}) {
  const { t } = useTranslation("directions-orders");
  return (
    <ScrollRegion label={t("order.journey.region")} className="od-rail-scroll">
      <JourneyRail
        flow="sales"
        size="full"
        current={journey.current}
        // The badge under the title says how late the order is, once. The rail
        // would add a second figure from another sum ("Now, late" beside the
        // wait), so it says "Now" only.
        late={false}
        tone={tone}
        details={journeyDetails(t, journey, true)}
      />
    </ScrollRegion>
  );
}
