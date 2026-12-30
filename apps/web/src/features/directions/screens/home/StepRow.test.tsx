import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import { holdBack } from "@/test/holdBack";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { FLOW, loadHomeNamespaces, renderHome, serveHome } from "./homeTestKit";

/** The orders in each step, as one row of nine figures at the end of Home. */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

const row = () => screen.findByRole("region", { name: "Orders in each step" });
const steps = async () => within(await row()).findAllByRole("listitem");

describe("the orders in each step", () => {
  it("are nine steps from left to right, each with its count and the link to its orders", async () => {
    serveHome({});
    renderHome("SUPPORT");
    const links = (await steps()).map((step) => within(step).getByRole("link"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      FLOW.steps.map(({ id }) => `/orders?step=${id}`),
    );
    expect(links.map((link) => link.textContent)).toEqual([
      "6PO received 6 orders",
      "22Stock check 22 orders, busiest step",
      "8PI sent 8 orders",
      "9Payment 9 orders",
      "10Packing 10 orders",
      "11Invoice 11 orders",
      "12Forwarder 12 orders",
      "13Customer told 13 orders",
      "14AWB/BL 14 orders",
    ]);
    // The figure is drawn once and read once, after the name of its step.
    expect(must(links[2])).toHaveAccessibleName("PI sent 8 orders");
  });

  it("mark the one step that holds the most, in words too", async () => {
    serveHome({});
    renderHome("SUPPORT");
    const marked = (await steps()).filter(
      (step) => step.dataset.busiest !== undefined,
    );
    expect(marked).toHaveLength(1);
    expect(within(must(marked[0])).getByRole("link")).toHaveAccessibleName(
      "Stock check 22 orders, busiest step",
    );
  });

  it("mark none when no order is open", async () => {
    serveHome({});
    server.use(
      http.get("*/api/v1/tracker/flow", () =>
        HttpResponse.json({
          data: {
            openOrders: 0,
            steps: FLOW.steps.map((step) => ({ ...step, count: 0 })),
          },
          meta: { mock: true },
        }),
      ),
    );
    renderHome("SUPPORT");
    expect(
      (await steps()).filter((step) => step.dataset.busiest !== undefined),
    ).toHaveLength(0);
    expect(within(await row()).getByText("0 sample orders")).toBeVisible();
  });

  it("say how many they count, and that they are samples", async () => {
    serveHome({});
    renderHome("SUPPORT");
    expect(
      await within(await row()).findByText("106 sample orders"),
    ).toBeVisible();
  });

  it("keep a place for how many they count while they load, and none when they cannot", async () => {
    serveHome({ flowStatus: 500 });
    const come = holdBack("*/api/v1/tracker/flow");
    renderHome("SUPPORT");
    const heading = await screen.findByRole("heading", {
      name: "Orders in each step",
    });
    const block = () =>
      heading.parentElement?.querySelector('[data-slot="skeleton"]');
    expect(block()).toBeInTheDocument();
    come();
    await within(await row()).findByRole("alert");
    expect(block()).toBeNull();
  });

  it("lead nowhere for a role that may not read Orders", async () => {
    serveHome({});
    renderHome("SUPPORT", { permissions: ["tracker.read", "tasks.complete"] });
    expect(await steps()).toHaveLength(9);
    expect(within(await row()).queryAllByRole("link")).toHaveLength(0);
  });

  it("are not drawn, and nothing is asked, for a role that may not read the tracker", async () => {
    const served = serveHome({});
    renderHome("SUPPORT", { permissions: ["orders.read", "tasks.complete"] });
    await screen.findByText("Nothing needs you right now");
    expect(
      screen.queryByRole("region", { name: "Orders in each step" }),
    ).toBeNull();
    expect(served.calls).not.toContain("GET /api/v1/tracker/flow");
  });

  it("show the error with its trace id and a retry when they cannot load, and the page stays", async () => {
    const served = serveHome({ flowStatus: 500 });
    renderHome("SUPPORT");
    const alert = await within(await row()).findByRole("alert");
    expect(alert).toHaveTextContent("trace-home-1");
    expect(screen.getByRole("region", { name: "My timeline" })).toBeVisible();
    const asked = () =>
      served.calls.filter((call) => call === "GET /api/v1/tracker/flow").length;
    const before = asked();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(asked()).toBeGreaterThan(before);
    });
  });
});
