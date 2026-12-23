import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { serveConfirmed } from "./reviewHarness";
import { loadWords, mountReview, screen, signIn, within } from "./reviewMount";
import { STORED_ID } from "./uploadHarness";

beforeAll(loadWords);
beforeEach(() => {
  FakeResizeObserver.width = 480;
});
afterEach(() => {
  signIn(null);
});

const createOrder = () => screen.findByRole("link", { name: "Create order" });

describe("a confirmed customer PO, and its order", () => {
  it("offers Create order to a person who may make orders, as the one primary button", async () => {
    serveConfirmed();
    mountReview({ status: "CONFIRMED" });
    const link = await createOrder();
    expect(link).toHaveAttribute("href", `/orders/new?document=${STORED_ID}`);
    expect(link.getAttribute("data-variant")).toBe("default");
    const others = screen
      .getAllByRole("button")
      .filter((b) => b.getAttribute("data-variant") === "default");
    expect(others).toEqual([]);
    // Reopen stays, and is quieter.
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("hides Create order from a role without orders.create", async () => {
    serveConfirmed();
    mountReview({ status: "CONFIRMED", role: "WAREHOUSE" });
    await screen.findByText("No order has been made from it yet.");
    expect(screen.queryByRole("link", { name: "Create order" })).toBeNull();
  });

  it("hides Create order on a document read as another type", async () => {
    serveConfirmed();
    mountReview({ status: "CONFIRMED", fieldsReadAs: "PROFORMA_INVOICE" });
    await screen.findByText("No order has been made from it yet.");
    expect(screen.queryByRole("link", { name: "Create order" })).toBeNull();
  });

  it("believes the fields read when it says there is no order, over a document read that still names one", async () => {
    serveConfirmed();
    mountReview({ status: "CONFIRMED", orderNo: "SO-20261224-0001" });
    await screen.findByText("No order has been made from it yet.");
    expect(screen.queryByText(/Order SO-20261224-0001/)).toBeNull();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument();
  });

  it("names the order once there is one, links to it, and has no Reopen", async () => {
    const stand = serveConfirmed();
    stand.orderNo = "SO-20261224-0001";
    mountReview({ status: "CONFIRMED" });
    expect(
      await screen.findByText(/Order SO-20261224-0001 was made from it\./),
    ).toBeInTheDocument();
    const link = screen.getByRole("link", {
      name: "Open order SO-20261224-0001",
    });
    expect(link).toHaveAttribute("href", "/orders/SO-20261224-0001");
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Create order" })).toBeNull();
    expect(
      screen.getByText(/cannot be reopened while an order was made from it/),
    ).toBeInTheDocument();
    expect(
      within(document.body).queryByText("No order has been made from it yet."),
    ).toBeNull();
  });
});
