import {
  createBrowserRouter,
  matchRoutes,
  type RouteObject,
} from "react-router";
import { describe, expect, it, vi } from "vitest";
import { recordFromMatches } from "@/lib/resolveRecord";
import { canonicalOrderAddress, orderRoutes } from "./routes";

/** The routes of orders under the address that the app gives them. */
const ORDERS: RouteObject = {
  path: "/orders",
  handle: { crumb: "Orders" },
  children: orderRoutes,
};

/** What the strip of open records reads of an address: the record it declares, if any. */
function recordAt(pathname: string) {
  const matches = matchRoutes([ORDERS], pathname);
  return matches
    ? recordFromMatches(
        matches.map((match) => ({
          pathname: match.pathname,
          params: match.params,
          handle: match.route.handle as unknown,
        })),
      )
    : null;
}

describe("the order routes", () => {
  it("make an order's page a record, so it opens as a tab named by its number", () => {
    expect(recordAt("/orders/SO-0082")).toEqual({
      key: "/orders/SO-0082",
      kind: "order",
      no: "SO-0082",
      listPath: "/orders",
    });
  });

  it("keep the form for a new order out of the strip", () => {
    expect(recordAt("/orders/new")).toBeNull();
  });

  it("keep the form of a revised PO out of it too, and name it in the trail", () => {
    const address = "/orders/SO-0082/revised-po";
    expect(recordAt(address)).toBeNull();
    expect(matchRoutes([ORDERS], address)?.at(-1)?.route.handle).toEqual({
      crumb: "orders:revise.crumb",
    });
  });
});

describe("canonicalOrderAddress", () => {
  const run = (path: string) =>
    canonicalOrderAddress({
      params: { orderNo: path.split(/[?#]/)[0]?.split("/").pop() ?? "" },
      request: new Request(`http://localhost/orders/${path}`),
      context: undefined,
    } as never);

  it("sends a lower-case number to its capitals, keeping the query", () => {
    const answer = run("so-0082?tab=documents");
    if (!(answer instanceof Response)) throw new Error("no redirect");
    expect(answer.headers.get("Location")).toBe(
      "/orders/SO-0082?tab=documents",
    );
  });

  it("keeps the form of a revised PO when it mends the number above it", () => {
    const match = matchRoutes([ORDERS], "/orders/so-0082/revised-po")?.at(-1);
    const loader = match?.route.loader;
    if (typeof loader !== "function") throw new Error("no loader");
    const answer: unknown = loader(
      {
        params: match?.params,
        request: new Request("http://localhost/orders/so-0082/revised-po"),
        context: undefined,
      } as never,
      undefined,
    );
    if (!(answer instanceof Response)) throw new Error("no redirect");
    expect(answer.headers.get("Location")).toBe("/orders/SO-0082/revised-po");
  });

  it("leaves the page before one step back when the browser opened the lower-case number", async () => {
    window.history.pushState(null, "", "/orders");
    window.history.pushState(null, "", "/orders/so-0082?tab=documents");
    const steps = window.history.length;
    const router = createBrowserRouter([
      { path: "/orders", children: orderRoutes },
    ]);
    try {
      await vi.waitFor(() => {
        expect(router.state.location.pathname).toBe("/orders/SO-0082");
      });
      expect(window.location.search).toBe("?tab=documents");
      expect(window.history.length).toBe(steps);
    } finally {
      router.dispose();
      window.history.replaceState(null, "", "/");
    }
  });

  it("lets a number that is already right through", () => {
    expect(run("SO-0082")).toBeNull();
  });

  it("leaves an address that cannot be an order number to the page, which says so", () => {
    expect(run("so_0082")).toBeNull();
  });
});
