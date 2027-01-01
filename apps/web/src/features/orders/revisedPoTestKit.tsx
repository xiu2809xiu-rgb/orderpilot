// Test-only: the page that enters a revised PO, at its own address in the app's routes.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { expect } from "vitest";
import type { Role } from "@orderpilot/shared";
import { CrumbProvider } from "@/app/shell/pageCrumb";
import { Toaster } from "@/components/common";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { orderRoutes } from "./routes";
import { EXISTING } from "./revisionTestKit";

export const ADDRESS = `/orders/${EXISTING}/revised-po`;
const COMPARE = "See what changes";
/** What stands in for the order's own page. */
export const ORDER_PAGE = "The page of the order";

/** What the page reads its words from, and the page itself: it is a part of its own in the build. */
export async function loadRevisedPo() {
  await i18n.loadNamespaces([
    "orders",
    "common",
    "document-form",
    "form",
    "linesGrid",
    "list-page",
    "components",
    "directions-orders",
    "directions-parts",
  ]);
  await import("./RevisedPoPage");
}

/** The address as the app would open it, signed in as `role`. The pages around it are named only. */
export function renderRevisedPo(path = ADDRESS, role: Role = "SUPPORT") {
  useSessionStore.setState({ status: "active", session: sessionFor(role) });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        path: "/orders",
        element: <Outlet />,
        children: [
          { path: ":orderNo", element: <p>{ORDER_PAGE}</p> },
          ...orderRoutes.filter(({ path }) => path?.endsWith("/revised-po")),
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <CrumbProvider>
        <Toaster />
        <RouterProvider router={router} />
      </CrumbProvider>
    </QueryClientProvider>,
  );
  return { router, client, ...view };
}

export const quantity = () =>
  screen.findByRole("textbox", { name: "Quantity, line 1" });
export const compareButton = () =>
  screen.findByRole("button", { name: COMPARE });

type User = ReturnType<typeof userEvent.setup>;

/** Types another quantity over the one the order has. */
export async function typeQuantity(user: User, value: string) {
  const field = await quantity();
  await user.clear(field);
  await user.type(field, value);
  await user.tab();
  await waitFor(() => {
    expect(field).toHaveValue(value);
  });
}

/** Types another quantity, and opens the panel that says what would change. */
export async function compareQuantity(user: User, value = "5") {
  await typeQuantity(user, value);
  await user.click(await compareButton());
  return screen.findByRole("region", { name: /^What changes with PO version/ });
}
