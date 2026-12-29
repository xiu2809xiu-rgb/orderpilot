import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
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

// The code of the form cannot be fetched, as after a release that took the
// old files away.
vi.mock("./DraftOrderPage", () => {
  throw new Error("no such file");
});

const DRAFT = "SO-20261108-0001";

beforeAll(loadNamespaces);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a draft whose form cannot be fetched", () => {
  it("is an error of the page, not a placeholder for ever", async () => {
    // React reports the error it hands to the page's own.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    stubApi({
      specs: [{ ...must(SPECS[0]), orderNo: DRAFT, entered: "draft" }],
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
          errorElement: <p>This page stopped</p>,
        },
      ],
      { initialEntries: [`/orders/${DRAFT}`] },
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <CrumbProvider>
          <RouterProvider router={router} />
        </CrumbProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("This page stopped")).toBeVisible();
  });
});
