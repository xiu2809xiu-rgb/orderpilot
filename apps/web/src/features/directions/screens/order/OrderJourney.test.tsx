import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { STEP_TIMES } from "../../data/index";
import { buildJourney } from "./journeyModel";
import { OrderJourney } from "./OrderJourney";

// Paid and waiting to be packed, which usually takes three days, for ten.
const journey = buildJourney({
  current: 5,
  events: [],
  stepTimes: STEP_TIMES.sales,
  today: "2026-11-20",
  since: new Date("2026-11-10T12:00:00.000Z"),
});

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-orders", "directions-parts"]);
});

describe("the nine steps on an order's own page", () => {
  it.each(["normal", "warning", "critical"] as const)(
    "take the colour of the order's health: %s",
    (tone) => {
      if (!journey) throw new Error("no journey");
      render(<OrderJourney journey={journey} tone={tone} />);
      const rail = screen.getByRole("list");
      expect(rail).toHaveAttribute("data-tone", tone);
      // The badge under the title says that it is late, once: the rail does not.
      expect(rail).not.toHaveAttribute("data-late");
    },
  );
});
