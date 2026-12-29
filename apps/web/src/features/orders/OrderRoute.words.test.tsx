import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { Suspense } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, expect, it } from "vitest";
import { CrumbProvider } from "@/app/shell/pageCrumb";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { watchWords } from "@/test/watchWords";
import { ORDER_FORM_WORDS } from "./orderFormWords";
import OrderRoute from "./OrderRoute";
import { fakeOrderPage, NEW_ORDER_NO } from "./orderTestKit";

// No word file is loaded beforehand here, as on the first page of a visit. A
// form that asked for its own only when it is drawn would take the whole page
// away until they are there.

const ROUTE = "The route's own placeholder";

beforeEach(() => {
  localStorage.clear();
});

it("brings the words of a draft's form with its code, so the page does not go once it is there", async () => {
  expect(
    ORDER_FORM_WORDS.filter((name) => i18n.hasLoadedNamespace(name)),
  ).toEqual([]);
  fakeOrderPage();
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
  const router = createMemoryRouter(
    [{ path: "/orders/:orderNo", element: <OrderRoute /> }],
    { initialEntries: [`/orders/${NEW_ORDER_NO}`] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <CrumbProvider>
        <Suspense fallback={<p>{ROUTE}</p>}>
          <RouterProvider router={router} />
        </Suspense>
      </CrumbProvider>
    </QueryClientProvider>,
  );
  expect(screen.getByText(ROUTE)).toBeVisible();
  await waitFor(() => {
    expect(document.querySelector(".od-order[aria-busy]")).not.toBeNull();
    expect(screen.queryByText(ROUTE)).toBeNull();
  });
  const page = watchWords();
  expect(
    await screen.findByRole("textbox", { name: "Quantity, line 1" }),
  ).toBeVisible();
  expect(page.went(ROUTE)).toBe(false);
});
