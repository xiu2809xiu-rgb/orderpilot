import type {
  DocumentChoices,
  DocumentList,
  DocumentListRow,
  DocumentState,
  Role,
  Session,
} from "@orderpilot/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { server } from "@/test/server";
import DocumentsPage from "./DocumentsPage";

/** The addresses the page asks, for a stand-in of the server. */
export const LIST = "*/api/v1/documents";
const CHOICES = "*/api/v1/documents/filters";

/** Every word file that the page draws with. */
export const PAGE_WORDS = [
  "documents",
  "common",
  "components",
  "list-page",
  "form",
];

export const ID = (n: number) =>
  `0192b2b0-0000-7000-8000-${String(n).padStart(12, "0")}`;

/** An upload that nobody has read. A newer one has a lower number. */
export function documentRow(
  n: number,
  state: DocumentState = "needs_review",
  over: Partial<DocumentListRow> = {},
): DocumentListRow {
  return {
    id: ID(n),
    name: `synthetic order ${String(n).padStart(4, "0")}.pdf`,
    kind: "pdf",
    byteSize: 86_016,
    state,
    createdAt: new Date(Date.now() - n * 60_000).toISOString(),
    type: null,
    typeDecided: false,
    company: null,
    customerNo: null,
    poNo: null,
    documentNo: null,
    documentDate: null,
    amount: null,
    currency: null,
    valuesConfirmed: false,
    orderNo: null,
    orderLink: null,
    storedBy: "SUPPORT",
    foundParts: [],
    ...over,
  };
}

const amount = (value: string | null): DocumentListRow["amount"] => ({
  field: "item.unitPrice",
  classification: "confidential",
  masked: value === null,
  value,
  reason: value === null ? "price" : null,
});

/** An amount that the server kept back from a role that sees no prices. */
export const MASKED = amount(null);

/** A customer's PO that a person has confirmed and made an order from. */
export const confirmedPo = (n: number, over: Partial<DocumentListRow> = {}) =>
  documentRow(n, "confirmed", {
    type: "CUSTOMER_PO",
    typeDecided: true,
    company: "Quillon Trading",
    customerNo: "C-0036",
    poNo: "PO-4500123",
    documentDate: "2026-12-17",
    amount: amount("7862.10"),
    currency: "USD",
    valuesConfirmed: true,
    orderNo: "SO-20261202-0001",
    orderLink: "MADE_FROM",
    ...over,
  });

/** A proforma invoice as the AI read it, which nobody has looked at. */
export const readInvoice = (n: number, over: Partial<DocumentListRow> = {}) =>
  documentRow(n, "needs_review", {
    type: "PROFORMA_INVOICE",
    company: "Barrow Components",
    poNo: "4500124",
    documentNo: "PI-7731",
    documentDate: "2026-12-18",
    amount: amount("1200.00"),
    currency: "SGD",
    ...over,
  });

export function documentPage(
  rows: DocumentListRow[],
  { total = rows.length, close = false } = {},
): DocumentList {
  return { data: rows, meta: { page: 1, pageSize: 25, total, close } };
}

/** Answers what the filters can offer, and keeps the questions. A test that says nothing offers nothing. */
export function offer(choices: Partial<DocumentChoices> = {}): Request[] {
  const asked: Request[] = [];
  server.use(
    http.get(CHOICES, ({ request }) => {
      asked.push(request);
      return HttpResponse.json({
        data: {
          companies: [],
          poNumbers: [],
          storedBy: ["SUPPORT"],
          ...choices,
        } satisfies DocumentChoices,
      });
    }),
  );
  return asked;
}

/** Answers every question for the list with these rows, and keeps the questions. */
export function answer(
  rows: DocumentListRow[],
  more?: { total?: number; close?: boolean },
): URLSearchParams[] {
  const asked: URLSearchParams[] = [];
  server.use(
    http.get(LIST, ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(documentPage(rows, more));
    }),
  );
  return asked;
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

/** The address the page is at. */
export const whereItIs = () => must(screen.getAllByTestId("where")[0]);

export const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** The page behind its address, with the upload page beside it to go to. */
export function documentsAt(path: string, client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

export function signIn(who: Role | Session) {
  useSessionStore.setState({
    status: "active",
    session: typeof who === "string" ? sessionFor(who) : who,
  });
}

export function renderDocuments(
  path = "/documents",
  who: Role | Session = "SUPPORT",
) {
  signIn(who);
  return render(documentsAt(path, newClient()));
}

/** The row that holds these words. */
export const rowOf = async (text: string | RegExp) =>
  must((await screen.findByText(text)).closest("tr"));
