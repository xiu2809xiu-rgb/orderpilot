import { screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cuesFor } from "@/features/nav";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import {
  loadNamespaces,
  nth,
  renderAt,
  SPECS,
  stubApi,
  type OrderSpec,
} from "../orders/ordersTestKit";
import { CountTile } from "./CountTile";

const DRAFT: OrderSpec = {
  ...nth(SPECS, 1),
  customerName: "Entered Here Ltd",
  entered: "draft",
};

beforeAll(async () => {
  await loadNamespaces();
});

beforeEach(() => {
  vi.unstubAllGlobals();
  useSessionStore.setState({ status: "active", session: null });
});

function cueOf(role: "SUPPORT", id: string) {
  const session = sessionFor(role);
  useSessionStore.setState({ status: "active", session });
  const found = cuesFor(session).find(({ cue }) => cue.id === id);
  if (!found) throw new Error(`${role} has no ${id} tile`);
  return found.cue;
}

describe("a home tile that opens the Orders workspace", () => {
  it("opens Orders with the same filter and counts what Orders shows", async () => {
    // Two orders entered here: Orders counts them as open, the tracker does not know them.
    stubApi({
      specs: [
        ...SPECS,
        { ...DRAFT, orderNo: "SO-9001" },
        { ...DRAFT, orderNo: "SO-9002" },
      ],
    });
    renderAt(<CountTile cue={cueOf("SUPPORT", "openOrders")} />, "/");
    const tile = await screen.findByRole("link", { name: /^Open orders\s*5$/ });
    expect(tile).toHaveAttribute("href", "/orders?open=true");
  });
});

describe("a home tile's label", () => {
  it("is the body tier, so that the hover fill and the tile light keep 4.5:1", async () => {
    stubApi({ specs: SPECS });
    renderAt(<CountTile cue={cueOf("SUPPORT", "openOrders")} />, "/");
    const tile = await screen.findByRole("link", {
      name: /^Open orders\s*\d+$/,
    });
    // The class is on the label's wrapper, which also holds the arrow.
    expect(
      must(within(tile).getByText("Open orders").parentElement),
    ).toHaveClass("text-muted-foreground");
  });
});
