import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SalesOrderDetail } from "@orderpilot/shared";
import { getOrdersOneQueryKey } from "@/lib/api/generated/endpoints/orders/orders";
import { axeViolations } from "@/test/axe";
import { held } from "@/test/held";
import { holdBack } from "@/test/holdBack";
import { refused } from "./orderTestKit";
import {
  ADDRESS,
  compareButton,
  loadRevisedPo,
  ORDER_PAGE,
  quantity,
  renderRevisedPo,
  typeQuantity,
} from "./revisedPoTestKit";
import {
  EXISTING,
  http,
  HttpResponse,
  serveRevision,
  server,
  submittedOrder,
} from "./revisionTestKit";

// Which orders a revised PO can be entered for, and what the page says when it cannot.

beforeAll(loadRevisedPo);
beforeEach(() => {
  localStorage.clear();
});

const ORDER_AT = "*/api/v1/orders/:orderNo";
const STOCK = "*/api/v1/master-data/available-stock";
const LAST_PRICES = "*/api/v1/master-data/customers/:no/last-prices";

describe("the page of a revised PO", () => {
  it.each<[string, Partial<SalesOrderDetail>]>([
    ["a draft", { captureState: "draft", poVersionNo: null }],
    ["a void order", { captureState: "void", poVersionNo: null }],
    ["a sample", { source: "sample", captureState: null, poVersionNo: null }],
    ["an order whose PI has gone out", { poRevision: "pi-sent" }],
    ["an order that is held for more than stock", { poRevision: "on-hold" }],
    ["an order that is cancelled or closed", { poRevision: "finished" }],
  ])("leads to the order's own page for %s", async (_, over) => {
    serveRevision({ stored: submittedOrder(over) });
    const { router } = renderRevisedPo();
    expect(await screen.findByText(ORDER_PAGE)).toBeVisible();
    expect(router.state.location.pathname).toBe(`/orders/${EXISTING}`);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("opens for an order that a team holds, and for one that no team holds", async () => {
    const { api } = serveRevision({
      stored: submittedOrder({
        workflowStatus: "On hold",
        workflowOwnerRole: "SUPPORT",
      }),
    });
    const first = renderRevisedPo();
    expect(await quantity()).toHaveValue("2");
    first.unmount();
    api.stored = submittedOrder();
    renderRevisedPo();
    expect(await quantity()).toHaveValue("2");
  });

  it("is refused to a role that may not change an order, and asks the server nothing", async () => {
    const { orderReads } = serveRevision();
    const { container } = renderRevisedPo(ADDRESS, "WAREHOUSE");
    expect(
      await screen.findByText("Your role cannot change orders."),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: `Revised PO for ${EXISTING}`,
      }),
    ).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(orderReads.orderReads).toBe(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says that an order was not found", async () => {
    serveRevision();
    server.use(http.get(ORDER_AT, refused(404, "NOT_FOUND", null)));
    renderRevisedPo();
    expect(
      await screen.findByRole("heading", { name: "That order was not found" }),
    ).toBeVisible();
    expect(
      screen.getByText(
        `There is no order ${EXISTING} for your role. Go back to the list and pick one.`,
      ),
    ).toBeVisible();
  });

  it("does not ask for an address that can be no order", async () => {
    const { orderReads } = serveRevision();
    renderRevisedPo("/orders/new_one/revised-po");
    expect(
      await screen.findByRole("heading", { name: "That order was not found" }),
    ).toBeVisible();
    expect(orderReads.orderReads).toBe(0);
  });

  it("opens with the order as it is now, not as another page kept it", async () => {
    const now = submittedOrder({ poVersionNo: 2, version: 5 });
    const [line] = now.lines;
    if (!line) throw new Error("no line");
    serveRevision({
      stored: { ...now, lines: [{ ...line, quantity: "3.000" }] },
    });
    renderRevisedPo(ADDRESS, "SUPPORT", submittedOrder());
    expect(await quantity()).toHaveValue("3");
    expect(await compareButton()).toHaveAccessibleDescription(
      "Change something first: so far this is PO version 2.",
    );
  });

  it("draws no form from what another page kept while the order is read", async () => {
    serveRevision();
    const giveOrder = holdBack(ORDER_AT);
    const { client } = renderRevisedPo(ADDRESS, "SUPPORT", submittedOrder());
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("textbox")).toBeNull();
    giveOrder();
    expect(await quantity()).toHaveValue("2");
  });

  it.each([
    ["the stock", STOCK],
    ["the last prices", LAST_PRICES],
  ])("waits with the form until %s of its lines is there", async (_, path) => {
    serveRevision();
    const letGo = holdBack(path);
    const { client, container } = renderRevisedPo();
    await waitFor(() => {
      expect(
        client.isFetching({
          predicate: ({ queryKey }) =>
            String(queryKey[0]).includes("/master-data/"),
        }),
      ).toBe(1);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(
      container.querySelector('[role="status"][aria-busy="true"]'),
    ).not.toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    letGo();
    expect(await quantity()).toHaveValue("2");
  });

  it("says that the order cannot be read now, though another page kept it", async () => {
    serveRevision();
    server.use(
      http.get(
        ORDER_AT,
        refused(500, "INTERNAL_ERROR", null, "x", "trace-read-2"),
      ),
    );
    renderRevisedPo(ADDRESS, "SUPPORT", submittedOrder());
    expect(await screen.findByText(/trace-read-2/)).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("offers to try again when the order cannot be read", async () => {
    const { api } = serveRevision();
    let broken = true;
    server.use(
      http.get(ORDER_AT, () =>
        broken
          ? refused(500, "INTERNAL_ERROR", null, "x", "trace-read-1")()
          : HttpResponse.json({ data: api.stored }),
      ),
    );
    const user = userEvent.setup();
    renderRevisedPo();
    expect(await screen.findByText(/trace-read-1/)).toBeVisible();
    broken = false;
    await user.click(screen.getByRole("button", { name: /Try again|Retry/ }));
    expect(await quantity()).toHaveValue("2");
  });

  it("names the order, and holds the place of the form, while it is on its way", async () => {
    const { api } = serveRevision();
    const answer = held();
    server.use(
      http.get(ORDER_AT, async () => {
        await answer.promise;
        return HttpResponse.json({ data: api.stored });
      }),
    );
    const { container } = renderRevisedPo();
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: `Revised PO for ${EXISTING}`,
      }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: EXISTING })).toHaveAttribute(
      "href",
      `/orders/${EXISTING}`,
    );
    // What the head of the form says is known before the order is.
    expect(screen.getByText("Not saved yet")).toBeVisible();
    expect(
      screen.getByText(
        "Change what the new PO says differently, then compare.",
      ),
    ).toBeVisible();
    expect(
      container.querySelector('[role="status"][aria-busy="true"]'),
    ).not.toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    answer.release();
    expect(await quantity()).toBeVisible();
  });

  it("writes the number in capitals and keeps what follows it", async () => {
    serveRevision();
    const { router } = renderRevisedPo(`${ADDRESS.toLowerCase()}?from=mail`);
    expect(await quantity()).toBeVisible();
    expect(router.state.location.pathname).toBe(ADDRESS);
    expect(router.state.location.search).toBe("?from=mail");
  });

  it("leaves what was typed alone when a later answer says something else", async () => {
    const { requests } = serveRevision();
    const user = userEvent.setup();
    const { client, router } = renderRevisedPo();
    await typeQuantity(user, "5");
    act(() => {
      client.setQueryData(getOrdersOneQueryKey(EXISTING), {
        data: submittedOrder({
          poVersionNo: 2,
          poRevision: "pi-sent",
        }),
      });
    });
    await user.click(await compareButton());
    expect(
      await screen.findByRole("region", { name: /^What changes with/ }),
    ).toBeVisible();
    expect(requests.previews.map((body) => body.lines[0]?.quantity)).toEqual([
      "5",
    ]);
    expect(router.state.location.pathname).toBe(ADDRESS);
  });

  it("starts anew for another order", async () => {
    const other = "SO-20261108-0009";
    serveRevision();
    server.use(
      http.get(ORDER_AT, ({ params }) => {
        const stored = submittedOrder({ orderNo: String(params.orderNo) });
        const [line] = stored.lines;
        if (line && params.orderNo === other) line.quantity = "9.000";
        return HttpResponse.json({ data: stored });
      }),
    );
    const user = userEvent.setup();
    const { router } = renderRevisedPo();
    await typeQuantity(user, "2");
    await act(() => router.navigate(`/orders/${other}/revised-po`));
    await waitFor(async () => {
      expect(await quantity()).toHaveValue("9");
    });
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: `Revised PO for ${other}`,
      }),
    ).toBeVisible();
  });
});
