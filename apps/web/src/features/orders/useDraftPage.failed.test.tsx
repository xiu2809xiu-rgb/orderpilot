import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import {
  createMemoryRouter,
  RouterProvider,
  useRouteError,
} from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CrumbProvider } from "@/app/shell/pageCrumb";
import {
  loadNamespaces,
  SPECS,
  stubApi,
} from "@/features/directions/screens/orders/ordersTestKit";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import OrderRoute from "./OrderRoute";

const asked = vi.hoisted(() => ({ times: 0 }));

// The code of the form cannot be fetched, as after a release that took the
// old files away.
vi.mock("./DraftOrderPage", () => {
  asked.times += 1;
  throw new Error("no such file");
});

const DRAFT = "SO-20261108-0001";

/** The page's own error, by its cause: the test runner wraps what a mock throws. */
function Stopped() {
  const error = useRouteError();
  return (
    <p>This page stopped: {error instanceof Error && String(error.cause)}</p>
  );
}

function open(orderNo: string) {
  stubApi({
    specs: [
      must(SPECS[0]),
      { ...must(SPECS[0]), orderNo: DRAFT, entered: "draft" },
    ],
  });
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
  const router = createMemoryRouter(
    [
      {
        path: "/orders/:orderNo",
        element: <OrderRoute />,
        errorElement: <Stopped />,
      },
    ],
    { initialEntries: [`/orders/${orderNo}`] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <CrumbProvider>
        <RouterProvider router={router} />
      </CrumbProvider>
    </QueryClientProvider>,
  );
}

beforeAll(loadNamespaces);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the code of an order's form", () => {
  it("is not asked for by an order that has none", async () => {
    open("SO-0001");
    expect(
      await screen.findByRole("heading", { level: 1, name: "SO-0001" }),
    ).toBeVisible();
    expect(asked.times).toBe(0);
  });

  it("is an error of the page when it cannot be fetched, not a placeholder for ever", async () => {
    // React reports the error it hands to the page's own.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    open(DRAFT);
    expect(
      await screen.findByText("This page stopped: Error: no such file"),
    ).toBeVisible();
  });
});
