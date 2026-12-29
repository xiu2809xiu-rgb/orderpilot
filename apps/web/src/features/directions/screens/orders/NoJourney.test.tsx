import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { loadNamespaces } from "./ordersTestKit";
import { NoJourney } from "./NoJourney";
import type { EntryFacts } from "./orderRow";

type Row = EntryFacts & { orderNo: string };

const HELD: Row = {
  orderNo: "SO-20261213-0003",
  source: "stored",
  captureState: "submitted",
  workflowStatus: "Fields confirmed",
};

const show = (row: Row, refused = false) =>
  render(
    <MemoryRouter>
      <NoJourney row={row} refused={refused} />
    </MemoryRouter>,
  );

beforeAll(loadNamespaces);

describe("NoJourney", () => {
  it("offers the steps page only to a role that may read the workflow", () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SYSTEM_ADMIN"),
    });
    show(HELD);
    expect(
      screen.getByText(/follows only the demo orders for now/),
    ).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("offers the steps of an order in the flow even to a role the tracker refuses (#616)", () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SUPPORT"),
    });
    show(HELD, true);
    const link = screen.getByRole("link", { name: "See its steps" });
    expect(link).toHaveAttribute("href", `/workflows/orders/${HELD.orderNo}`);
    // It stands in a sentence, where its colour alone does not mark it.
    expect(link).toHaveClass("underline");
  });

  it.each([
    ["draft", "The steps start once this order is submitted."],
    [
      "void",
      "This order was dropped before it was submitted, so it has no steps.",
    ],
  ] as const)("says why a %s order has none", (captureState, words) => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SUPPORT"),
    });
    show({ ...HELD, captureState, workflowStatus: null });
    expect(screen.getByText(words)).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps the words for an order no team holds", () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SUPPORT"),
    });
    show({ ...HELD, workflowStatus: null });
    expect(
      screen.getByText(
        "This order has no journey: it is not in the order flow.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
