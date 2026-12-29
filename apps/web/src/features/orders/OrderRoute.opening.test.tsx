import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CrumbProvider } from "@/app/shell/pageCrumb";
import { loadNamespaces } from "@/features/directions/screens/orders/ordersTestKit";
import i18n from "@/i18n";
import { getOrdersOneQueryKey } from "@/lib/api/generated/endpoints/orders/orders";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import { lateNews } from "@/test/lateNews";
import { must } from "@/test/must";
import { watchWords } from "@/test/watchWords";
import { ORDER_FORM_WORDS } from "./orderFormWords";
import OrderRoute from "./OrderRoute";
import {
  draftDetail,
  errorBody,
  fakeOrderPage,
  http,
  HttpResponse,
  maskedPrice,
  NEW_ORDER_NO,
  server,
} from "./orderTestKit";

// A stored draft at the address the app uses, with the real form in it.

beforeAll(async () => {
  await loadNamespaces();
  await i18n.loadNamespaces([...ORDER_FORM_WORDS, "directions-home"]);
});

beforeEach(() => {
  localStorage.clear();
});

const stockAnswer = () =>
  HttpResponse.json({
    data: [{ itemNo: "I-0001", availableStock: "40.000", unit: "PCS" }],
    meta: { mock: true },
  });

const askingTwice = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: 1, retryDelay: 60_000 } },
  });

function open(client = createQueryClient()) {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
  const router = createMemoryRouter(
    [{ path: "/orders/:orderNo", element: <OrderRoute /> }],
    { initialEntries: [`/orders/${NEW_ORDER_NO}`] },
  );
  render(
    <QueryClientProvider client={client}>
      <CrumbProvider>
        <RouterProvider router={router} />
      </CrumbProvider>
    </QueryClientProvider>,
  );
  return client;
}

const placeholder = () => document.querySelector(".od-order[aria-busy]");
const quantity = () =>
  screen.queryByRole("textbox", { name: "Quantity, line 1" });

describe("opening a stored draft", () => {
  it("shows one placeholder from the first moment until the form is there with what is known of its lines", async () => {
    const { requests } = fakeOrderPage();
    const stock = held();
    server.use(
      http.get("*/api/v1/master-data/available-stock", async () => {
        await stock.promise;
        return stockAnswer();
      }),
    );
    // The order can reach the page inside before it reaches the route.
    lateNews();
    const page = watchWords();
    const client = open();
    const first = must(placeholder());
    await waitFor(() => {
      expect(requests.lastPriceReads).toBe(1);
      expect(client.isFetching()).toBe(1);
    });
    expect(placeholder()).toBe(first);
    expect(quantity()).toBeNull();

    stock.release();
    expect(
      await screen.findByRole("textbox", { name: "Quantity, line 1" }),
    ).toHaveValue("2");
    expect(placeholder()).toBeNull();
    expect(screen.getByText("40 PCS available")).toBeVisible();
    expect(screen.getByText("Last USD 17.90")).toBeVisible();
    expect(page.went("Not known")).toBe(false);
    expect(page.went("Current Stage")).toBe(false);
    expect(page.went("Loading")).toBe(true);
    // The form asks the same two questions, and finds them answered.
    expect(requests.lastPriceReads).toBe(1);
  });

  it("asks for no last price when the person may see none", async () => {
    const [line] = draftDetail().lines;
    const { requests } = fakeOrderPage({
      detail: () =>
        draftDetail({
          amount: maskedPrice,
          lines: [
            {
              ...must(line),
              unitPrice: maskedPrice,
              lineAmount: maskedPrice,
            },
          ],
        }),
      masked: true,
    });
    open();
    expect(
      await screen.findByRole("textbox", { name: "Quantity, line 1" }),
    ).toHaveValue("2");
    expect(requests.lastPriceReads).toBe(0);
  });

  it("does not wait for a look-up that has failed once", async () => {
    fakeOrderPage();
    server.use(
      http.get("*/api/v1/master-data/available-stock", () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR"), { status: 500 }),
      ),
    );
    open(askingTwice());
    await waitFor(() => {
      expect(quantity()).toBeVisible();
    });
    expect(screen.getByText("Not known")).toBeVisible();
  });

  it("leaves the form on the screen when its lines come to hold another item", async () => {
    fakeOrderPage();
    const client = open();
    await waitFor(() => {
      expect(quantity()).toBeVisible();
    });
    const form = quantity();
    server.use(
      http.get(
        "*/api/v1/master-data/available-stock",
        () => new Promise<never>(() => undefined),
      ),
    );
    const [line] = draftDetail().lines;
    act(() => {
      client.setQueryData(getOrdersOneQueryKey(NEW_ORDER_NO), {
        data: draftDetail({ lines: [{ ...must(line), itemNo: "I-0002" }] }),
      });
    });
    await waitFor(() => {
      expect(client.isFetching()).toBeGreaterThan(0);
    });
    expect(quantity()).toBe(form);
    expect(placeholder()).toBeNull();
  });
});
