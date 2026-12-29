import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { errorBody, sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import { loadNamespaces, renderAt, stubApi } from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import { flowOf, stubFlow } from "./orderPageTestKit";

// What stands above the rest of the page would push it down if it came later:
// the steps, the latest act and the person's own task. The page waits for them
// with one placeholder, and only the first time.

const ORDER = "SO-0001";

const PARTS = [
  ["the order", /\/v1\/orders\/SO-0001$/],
  ["what the tracker says of it", /\/tracker\/orders\/SO-0001$/],
  ["its steps", /\/tracker\/flow$/],
  ["its latest act", /\/workflows\/orders\/SO-0001\/flow$/],
  ["the person's own task", /\/workflows\/tasks$/],
] as const;

const pathOf = (input: RequestInfo | URL) =>
  new URL(
    input instanceof Request ? input.url : String(input),
    "http://localhost",
  ).pathname;

/** Holds the answers of one address back until the test lets them go. */
function hold(address: RegExp): () => void {
  const { promise, release } = held();
  const answer = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (address.test(pathOf(input))) await promise;
      return answer(input, init);
    }),
  );
  return release;
}

/** Refuses the order itself with `status`, until the test lets it be read. */
function refuseOrder(status: number, body: unknown = null): () => void {
  const answer = globalThis.fetch;
  let refused = true;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      refused && pathOf(input).endsWith("/v1/orders/SO-0001")
        ? Promise.resolve(Response.json(body, { status }))
        : answer(input, init),
    ),
  );
  return () => {
    refused = false;
  };
}

const open = (page = <OrderPage orderNo={ORDER} />) => {
  const client = createQueryClient();
  renderAt(page, `/orders/${ORDER}`, client);
  return client;
};
const placeholder = () => document.querySelector(".od-order[aria-busy]");
const title = () => screen.queryByRole("heading", { level: 1, name: ORDER });

beforeAll(loadNamespaces);

beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
  stubApi();
  stubFlow(() => flowOf(ORDER));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the order page's one wait", () => {
  it.each(PARTS)("lasts until %s is there", async (_, address) => {
    const letGo = hold(address);
    const client = open();
    const first = placeholder();
    expect(first).not.toBeNull();
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    expect(placeholder()).toBe(first);
    expect(title()).toBeNull();
    letGo();
    await waitFor(() => {
      expect(title()).toBeVisible();
    });
    expect(placeholder()).toBeNull();
  });

  it("is not made longer by a part that has failed and is asked again", async () => {
    const answer = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
        /\/tracker\/flow$|\/workflows\/tasks$/.test(pathOf(input))
          ? Promise.resolve(new Response(null, { status: 503 }))
          : answer(input, init),
      ),
    );
    const client = open();
    await waitFor(() => {
      expect(title()).toBeVisible();
    });
    // Both are between two tries.
    expect(client.isFetching()).toBe(2);
  });

  it("lasts as long for an order that only the tracker knows", async () => {
    refuseOrder(404, errorBody("NOT_FOUND"));
    const letGo = hold(/\/workflows\/orders\/SO-0001\/flow$/);
    const client = open();
    const first = placeholder();
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    expect(placeholder()).toBe(first);
    letGo();
    await waitFor(() => {
      expect(title()).toBeVisible();
    });
  });

  it("gives way at once to an order that cannot be read, and is there for the next try", async () => {
    const user = userEvent.setup();
    const allow = refuseOrder(400);
    const letGo = hold(/\/workflows\/orders\/SO-0001\/flow$/);
    const client = open();
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(client.isFetching()).toBeGreaterThan(0);
    allow();
    await user.click(again);
    await waitFor(() => {
      const [order] = client.getQueryCache().findAll({
        predicate: ({ queryKey }) =>
          String(queryKey[0]).endsWith(`/v1/orders/${ORDER}`),
      });
      expect(order?.state.status).toBe("success");
      expect(client.isFetching()).toBe(1);
    });
    expect(placeholder()).not.toBeNull();
    expect(title()).toBeNull();
    letGo();
    await waitFor(() => {
      expect(title()).toBeVisible();
    });
  });

  it("is over for good: a part that is asked for again takes nothing away", async () => {
    const client = open();
    await waitFor(() => {
      expect(title()).toBeVisible();
    });
    const heading = title();
    hold(/\/workflows\/orders\/SO-0001\/flow$|\/workflows\/tasks$/);
    act(() => {
      client.removeQueries({ type: "inactive" });
      void client.resetQueries({
        predicate: ({ queryKey }) =>
          String(queryKey[0]).includes("/workflows/"),
      });
    });
    await waitFor(() => {
      expect(client.isFetching()).toBe(2);
    });
    expect(title()).toBe(heading);
    expect(placeholder()).toBeNull();
  });

  it("goes on for an order that has another page", async () => {
    const client = open(
      <OrderPage
        orderNo={ORDER}
        isElsewhere={(order) => order.orderNo === ORDER}
      />,
    );
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
      expect(client.getQueryCache().getAll().length).toBeGreaterThan(3);
    });
    expect(placeholder()).not.toBeNull();
    expect(title()).toBeNull();
  });
});
