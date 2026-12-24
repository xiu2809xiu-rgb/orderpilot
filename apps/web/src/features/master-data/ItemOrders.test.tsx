import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import type { ItemDetail } from "@orderpilot/shared";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { ItemOrders } from "./ItemOrders";
import { shortItem } from "./masterDataTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces(["master-data", "common", "components"]);
  useSessionStore.getState().setSession(sessionFor("SUPPORT"));
});

function show(breakdown: ItemDetail["salesOrderBreakdown"], qty: string) {
  const item = {
    ...shortItem.data,
    qtyOnSalesOrder: qty,
    salesOrderBreakdown: breakdown,
  };
  return render(
    <MemoryRouter>
      <ItemOrders item={item} />
    </MemoryRouter>,
  );
}

const TODAYS = [
  "Demand under review",
  "Orders above, counted in On sales orders",
  "Orders above, held out as demand under review",
];
const COUNTED = [
  "Waiting on its SPR, counted in On sales orders",
  "Orders above, not waiting on an SPR",
  "Orders above, waiting on an SPR",
  "In this mock of Business Central every open line counts, so the lines waiting on an SPR are in On sales orders.",
];

describe("the open orders of an item, and how they make up On sales orders", () => {
  it("keeps today's wording when held-out lines are not counted", () => {
    show({ listed: "30", heldOut: "146", heldOutCounted: false }, "30");
    for (const text of TODAYS) expect(screen.getByText(text)).toBeVisible();
    for (const text of COUNTED) expect(screen.queryByText(text)).toBeNull();
  });

  it("says the held-out lines are counted when the source counts them", () => {
    show({ listed: "30", heldOut: "146", heldOutCounted: true }, "176");
    for (const text of COUNTED) expect(screen.getByText(text)).toBeVisible();
    for (const text of TODAYS) expect(screen.queryByText(text)).toBeNull();
    // The two parts and the figure, in the order they add up.
    const terms = screen.getAllByRole("term").map((el) => el.textContent);
    expect(terms).toEqual([
      "Orders above, not waiting on an SPR",
      "Orders above, waiting on an SPR",
      "On sales orders",
    ]);
  });

  it("adds no row and no note when no line is held out, whatever the source counts", () => {
    show({ listed: "30", heldOut: "0", heldOutCounted: true }, "30");
    expect(screen.queryByText("Orders above, waiting on an SPR")).toBeNull();
    expect(screen.queryByText(COUNTED[3] ?? "")).toBeNull();
  });
});
