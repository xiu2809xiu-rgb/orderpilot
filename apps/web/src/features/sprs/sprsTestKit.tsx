import type { Role, Session, SprList, SprRow } from "@orderpilot/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { server } from "@/test/server";
import SprsPage from "./SprsPage";

/** The address the page asks, for a stand-in of the server. */
export const LIST = "*/api/v1/sprs";
const CHOICES = "*/api/v1/master-data/filters";

/** Every word file that the page draws with. */
export const PAGE_WORDS = ["sprs", "common", "components", "list-page", "form"];

/** An amount as the server sends it: kept back when there is no value. */
const amount = (value: string | null): SprRow["amount"] => ({
  field: "item.unitCost",
  classification: "confidential",
  masked: value === null,
  value,
  reason: value === null ? "price" : null,
});

/** The amount of a role that sees no costs. */
export const MASKED = amount(null);

export const NUMBER = (n: number) => `SPR-20261220-${String(9000 + n)}`;

/** An SPR that waits for an approver. */
export function sprRow(n: number, over: Partial<SprRow> = {}): SprRow {
  return {
    recordNo: NUMBER(n),
    source: "sample",
    state: "with-approvers",
    held: { by: "APPROVER", since: "2026-12-20T02:00:00.000Z" },
    item: {
      no: "I-0064",
      description: "Asus Monitor 24-inch",
      partNumber: "90ZZ0064-M01",
      brand: "Asus",
    },
    vendor: { no: "V-0003", name: "Harbour Supply" },
    quantity: "18",
    amount: amount("1980.00"),
    currencyCode: "USD",
    requestedBy: "Priya Nair",
    requestedAt: "2026-12-19T02:00:00.000Z",
    needBy: "2027-01-12",
    purchaseOrderNo: null,
    ...over,
  };
}

/** One that somebody started and nobody has asked for yet, as bare as one can be. */
export const DRAFT = sprRow(0, {
  recordNo: "SPR-20270101-0001",
  source: "stored",
  state: "draft",
  held: { by: "PRODUCT_MANAGER", since: "2027-01-01T02:00:00.000Z" },
  requestedBy: null,
  requestedAt: null,
  needBy: null,
});

/** One in each state with a page of its own, in the order of the server: what waits comes first. */
export const EVERY_STATE: readonly SprRow[] = [
  sprRow(1),
  sprRow(2, {
    state: "suggested",
    held: { by: "PRODUCT_MANAGER", since: "2026-12-21T02:00:00.000Z" },
    requestedBy: null,
    requestedAt: null,
  }),
  sprRow(3, {
    state: "rejected",
    held: { by: "PRODUCT_MANAGER", since: "2026-12-22T02:00:00.000Z" },
  }),
  sprRow(4, {
    state: "approved",
    held: { by: "PRODUCT_MANAGER", since: "2026-12-23T02:00:00.000Z" },
  }),
  sprRow(5, { state: "ordered", held: null, purchaseOrderNo: "PO-0033" }),
];

/** How many the list has, and how many of them are samples: all of them, when it is left out. */
interface Size {
  readonly total?: number;
  readonly samples?: number;
}

export function sprPage(rows: readonly SprRow[], size: Size = {}): SprList {
  const total = size.total ?? rows.length;
  const samples = size.samples ?? total;
  return {
    data: [...rows],
    meta: { page: 1, pageSize: 25, total, samples, mock: true },
  };
}

/** Answers every question for the list with these rows, and keeps the questions. */
export function answer(
  rows: readonly SprRow[],
  size?: Size,
): URLSearchParams[] {
  const asked: URLSearchParams[] = [];
  server.use(
    http.get(LIST, ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(sprPage(rows, size));
    }),
  );
  return asked;
}

/** Answers what the filters can offer, and counts the questions. */
export function offer(): { asked: number } {
  const calls = { asked: 0 };
  server.use(
    http.get(CHOICES, () => {
      calls.asked += 1;
      return HttpResponse.json({
        data: {
          brands: ["Asus", "Lenovo"],
          categories: [],
          vendors: [{ no: "V-0003", name: "Harbour Supply" }],
          countries: [],
          paymentTerms: [],
        },
      });
    }),
  );
  return calls;
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

/** The address the page is at. */
export const whereItIs = () => must(screen.getAllByTestId("where")[0]);

export const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** The page behind its address, as somebody opens it. */
export function renderSprs(
  path = "/sprs",
  who: Role | Session = "PRODUCT_MANAGER",
  client = newClient(),
) {
  useSessionStore
    .getState()
    .setSession(typeof who === "string" ? sessionFor(who) : who);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/sprs" element={<SprsPage />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The row of an SPR. */
export const rowOf = async (n: number) =>
  must((await screen.findByRole("link", { name: NUMBER(n) })).closest("tr"));
