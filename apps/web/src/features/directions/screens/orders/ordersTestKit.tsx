import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { vi } from "vitest";
import type { CheckOutcome, PoRevisionState } from "@orderpilot/shared";
import { Toaster } from "@/components/common/Toaster";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import type { OrderRow } from "./orderRow";

// What the preview's two screens read, as the real API would send it: the same
// shapes, a few rows. Nothing here is typed into a screen itself.

export const NAMESPACES = [
  "directions",
  "directions-orders",
  "directions-parts",
  "home",
  "components",
  "common",
];

export async function loadNamespaces(): Promise<void> {
  await i18n.loadNamespaces(NAMESPACES);
}

const NOW = Date.now();
const day = (daysFromNow: number) =>
  new Date(NOW + daysFromNow * 86_400_000).toISOString();
const dateOnly = (daysFromNow: number) => day(daysFromNow).slice(0, 10);

/**
 * The calendar day so many days before today, as the sample orders are dated.
 * A test that filters by date counts its range with this. A range of fixed
 * calendar days holds a sample order only until the date moves on.
 */
export const daysAgo = (days: number) => dateOnly(-days);

/** Singapore keeps one offset all year: eight hours ahead of UTC. */
const SINGAPORE_AHEAD_MS = 8 * 3_600_000;

/**
 * A moment on Singapore's calendar: so many days from its today, so many hours
 * after nine in the morning there. An order's sample events are dated with
 * this and not with "now plus some hours", because the page counts Singapore
 * calendar days, and four hours after now is tomorrow there for any test that
 * runs after eight in the evening.
 */
const morningIn = (daysFromToday: number, hours: number) => {
  const midnight =
    Math.floor((NOW + SINGAPORE_AHEAD_MS) / 86_400_000) * 86_400_000 -
    SINGAPORE_AHEAD_MS;
  return new Date(
    midnight + daysFromToday * 86_400_000 + (9 + hours) * 3_600_000,
  ).toISOString();
};

const OPEN_MASK = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: false,
  reason: null,
};

export function amount(value: string, masked = false) {
  return masked
    ? { ...OPEN_MASK, masked: true, value: null, reason: "price" }
    : { ...OPEN_MASK, value };
}

export interface OrderSpec {
  orderNo: string;
  customerNo: string;
  customerName: string;
  status: { code: string; label: string };
  ownerRole: string;
  daysOverdue?: number;
  openExceptions?: number;
  shortBy?: string;
  value: string;
  orderedDaysAgo: number;
  shipInDays: number | null;
  /** An order entered here: the tracker does not know it, and it has an entry state. */
  entered?: "draft" | "submitted" | "void";
  /** The label area 2 reports for an entered order, when a team holds it. */
  workflowLabel?: string;
  /** The team area 2 reports as holding an entered order, with its label. */
  workflowOwner?: "SUPPORT" | "PRODUCT_MANAGER" | "FINANCE";
  /** The PO version a submitted order is at; 1 when it is not said. */
  poVersionNo?: number;
  /** Whether a submitted order takes another PO version; it does when it is not said. */
  poRevision?: PoRevisionState;
  /** How many items are short, when `shortBy` is set. The first is I-0190. */
  shortItems?: number;
}

export const SPECS: OrderSpec[] = [
  {
    orderNo: "SO-0001",
    customerNo: "C-0001",
    customerName: "Alpha Traders",
    status: { code: "sample-awaiting-payment", label: "Waiting for payment" },
    ownerRole: "FINANCE",
    daysOverdue: 3,
    value: "7960.80",
    orderedDaysAgo: 14,
    shipInDays: 7,
  },
  {
    orderNo: "SO-0002",
    customerNo: "C-0002",
    customerName: "Beta Stores",
    status: { code: "sample-pi-to-send", label: "Proforma invoice to send" },
    ownerRole: "SUPPORT",
    value: "15676.34",
    orderedDaysAgo: 6,
    shipInDays: 17,
  },
  {
    orderNo: "SO-0003",
    customerNo: "C-0003",
    customerName: "Gamma Electronics",
    status: {
      code: "sample-packing-list-mismatch",
      label: "Packing list differs from the PO",
    },
    ownerRole: "WAREHOUSE",
    openExceptions: 1,
    value: "31406.97",
    orderedDaysAgo: 15,
    shipInDays: -2,
  },
  {
    orderNo: "SO-0004",
    customerNo: "C-0001",
    customerName: "Alpha Traders",
    status: { code: "sample-closed", label: "Closed" },
    ownerRole: "FINANCE",
    shortBy: "20.00",
    value: "4100.00",
    orderedDaysAgo: 40,
    shipInDays: -20,
  },
];

export const FLOW = {
  openOrders: 3,
  steps: [
    ["poIn", ["sample-po-received", "sample-extracted-awaiting-review"]],
    ["stock", ["sample-short-stock", "sample-pending-approval"]],
    ["pi", ["sample-pi-to-send"]],
    ["payment", ["sample-awaiting-payment"]],
    ["pack", ["sample-ready-to-pick"]],
    ["documents", ["sample-packing-list-mismatch"]],
    ["forwarder", ["sample-shipped"]],
    ["customerTold", ["sample-invoiced"]],
    ["awbAndPermit", ["sample-awb-overdue"]],
  ].map(([id, statuses]) => ({ id, statuses, count: 1 })),
};

function ordersRow(spec: OrderSpec, masked: boolean) {
  return {
    orderNo: spec.orderNo,
    source: spec.entered ? "stored" : "sample",
    captureState: spec.entered ?? null,
    customerNo: spec.customerNo,
    customerName: spec.customerName,
    externalDocumentNo: `PO-${spec.orderNo}`,
    orderDate: dateOnly(-spec.orderedDaysAgo),
    shipmentDate: spec.shipInDays === null ? null : dateOnly(spec.shipInDays),
    workflowStatus: spec.entered
      ? (spec.workflowLabel ?? null)
      : spec.status.label,
    workflowOwnerRole: spec.entered ? (spec.workflowOwner ?? null) : null,
    amount: amount(spec.value, masked),
    currencyCode: "USD",
    shortage: spec.shortBy
      ? {
          itemNo: "I-0190",
          ordered: "100.00",
          availableStock: "80.00",
          shortBy: spec.shortBy,
        }
      : null,
    shortageCount: spec.shortBy ? (spec.shortItems ?? 1) : 0,
  };
}

function trackerRow(spec: OrderSpec, masked = false) {
  return {
    orderNo: spec.orderNo,
    externalDocumentNo: `PO-${spec.orderNo}`,
    customerNo: spec.customerNo,
    customerName: spec.customerName,
    status: spec.status,
    ownerRole: spec.ownerRole,
    overdue: {
      overdue: (spec.daysOverdue ?? 0) > 0,
      daysOverdue: spec.daysOverdue ?? 0,
      reason: spec.daysOverdue ? `${spec.status.label} was due` : null,
    },
    openExceptions: spec.openExceptions ?? 0,
    shipmentDate: spec.shipInDays === null ? null : dateOnly(spec.shipInDays),
    orderDate: dateOnly(-spec.orderedDaysAgo),
    // Masked as the Orders list masks it (#291). The screens still take the
    // amount from the Orders list only.
    amount: amount(spec.value, masked),
    currencyCode: "USD",
  };
}

/** The order's own events: it is paid and waits to be packed. */
export function timelineOf(spec: OrderSpec) {
  const at = (hours: number) => morningIn(-spec.orderedDaysAgo, hours);
  const steps = [
    ["Customer PO received", "System", 0],
    ["Fields read from the PO", "System", 1],
    ["Stock checked against the order", "Support", 2],
    ["Proforma invoice sent", "Support", 3],
    ["Payment received", "Finance", 4],
  ].map(([title, actor, hours], index, all) => ({
    id: `${spec.orderNo}-step-${String(index + 1)}`,
    at: at(Number(hours)),
    actor: String(actor),
    title: String(title),
    effect: `Effect of ${String(title)}`,
    current: index === all.length - 1,
  }));
  const check = (id: string, outcome: CheckOutcome, types: string[]) => ({
    id,
    ruleId: `mock.${id}`,
    ruleLabel: `Rule ${id}`,
    orderNo: spec.orderNo,
    outcome,
    expected: "83",
    actual: outcome === "pass" ? "83" : "75",
    tolerance: { label: "Exact", value: "0" },
    evidence: types.map((documentType) => ({
      documentId: `${spec.orderNo}-${documentType.toLowerCase()}`,
      documentType,
      location: "line 1",
      value: "83",
    })),
    checkedAt: at(5),
  });
  return {
    orderNo: spec.orderNo,
    externalDocumentNo: `PO-${spec.orderNo}`,
    customerNo: spec.customerNo,
    customerName: spec.customerName,
    status: spec.status,
    ownerRole: spec.ownerRole,
    overdue: trackerRow(spec).overdue,
    steps,
    checks: [
      check("customer", "pass", ["CUSTOMER_PO"]),
      check("quantity", "fail", ["CUSTOMER_PO", "PACKING_LIST"]),
    ],
    matches: [
      {
        kind: "customer",
        printedNo: spec.customerNo,
        printedName: spec.customerName.toUpperCase(),
        matchedNo: spec.customerNo,
        matchedName: spec.customerName,
        possibleMatches: [{ no: "C-0009", name: "Look-alike Ltd" }],
      },
    ],
  };
}

function detailOf(spec: OrderSpec, masked: boolean) {
  const line = (n: number, price: string, quantity: string) => ({
    lineNo: n,
    itemNo: `I-000${String(n)}`,
    description: `Item ${String(n)}`,
    quantity,
    qtyToShip: quantity,
    unitPrice: amount(price, masked),
    lineAmount: amount(String(Number(price) * Number(quantity)), masked),
    shortBy: n === 2 ? "5" : null,
  });
  return {
    ...ordersRow(spec, masked),
    prepaymentPercent: "30",
    navisionNo: spec.orderNo,
    version: null,
    // Only a submitted order has a PO version, as the API says.
    poVersionNo: spec.entered === "submitted" ? (spec.poVersionNo ?? 1) : null,
    poRevision:
      spec.entered === "submitted" ? (spec.poRevision ?? "open") : null,
    lines: [line(1, "169.19", "83"), line(2, "553.93", "20")],
  };
}

export interface ApiOptions {
  masked?: boolean;
  ordersFail?: boolean;
  /** The tracker answers 403, as for a role that may not read it. */
  trackerForbidden?: boolean;
  /** The tracker answers 500, as when the whole API is down. */
  trackerFail?: boolean;
  /** The orders list answers 403, as for a role that may not read orders. */
  ordersForbidden?: boolean;
  /** One order's page cannot be read: the server answers 500. */
  orderFails?: boolean;
  /** What the matches route answers; without it the order has no rows. */
  matches?: unknown;
  /** The matches route answers 500. */
  matchesFail?: boolean;
  /** The matches route answers 403. */
  matchesForbidden?: boolean;
  tasks?: Record<string, unknown>[];
  /** What the source read of an order answers: null for an order typed in or a sample. */
  source?: unknown;
  specs?: OrderSpec[];
  /** Orders with a document to confirm. */
  toConfirm?: string[];
  /** The documents the workflow lists for an order; without them its flow is unknown (404). */
  flowDocuments?: unknown[];
}

function reply(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

const notFound = () =>
  reply(
    {
      error: { code: "NOT_FOUND", message: "x", details: null, traceId: "t1" },
    },
    404,
  );

/** Stubs fetch with the API's answers. Returns the paths asked, in order. */
export function stubApi(options: ApiOptions = {}): string[] {
  const specs = options.specs ?? SPECS;
  const masked = options.masked ?? false;
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
        "http://localhost",
      );
      calls.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);
      const path = url.pathname;
      if (path.endsWith("/source-document")) {
        return reply({ data: options.source ?? null });
      }
      const page = (rows: unknown[]) =>
        reply({
          data: rows,
          meta: { page: 1, pageSize: 200, total: rows.length, mock: true },
        });
      if (path.endsWith("/orders") && !path.includes("/tracker")) {
        if (options.ordersForbidden) {
          return reply(
            {
              error: {
                code: "FORBIDDEN",
                message: "x",
                details: null,
                traceId: "trace-403",
              },
            },
            403,
          );
        }
        if (options.ordersFail) {
          return reply(
            {
              error: {
                code: "VALIDATION_FAILED",
                message: "x",
                details: null,
                traceId: "trace-123",
              },
            },
            400,
          );
        }
        return page(specs.map((spec) => ordersRow(spec, masked)));
      }
      if (path.includes("/tracker/") && options.trackerFail) {
        return reply(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "x",
              details: null,
              traceId: "trace-tracker-500",
            },
          },
          500,
        );
      }
      if (path.includes("/tracker/") && options.trackerForbidden) {
        return reply(
          {
            error: {
              code: "FORBIDDEN",
              message: "x",
              details: null,
              traceId: "trace-403",
            },
          },
          403,
        );
      }
      if (path.endsWith("/tracker/orders")) {
        const wanted = url.searchParams.get("documentToConfirm") === "true";
        const search = url.searchParams.get("search");
        const rows = specs
          // The tracker does not know an order that is only a draft here.
          .filter((spec) => !spec.entered)
          .filter((spec) =>
            wanted ? (options.toConfirm ?? []).includes(spec.orderNo) : true,
          )
          .filter((spec) => (search ? spec.orderNo === search : true));
        return page(rows.map((spec) => trackerRow(spec, masked)));
      }
      if (path.endsWith("/tracker/flow")) {
        return reply({ data: FLOW, meta: { mock: true } });
      }
      const matchesOf = /\/orders\/(SO-[\w-]+)\/matches$/.exec(path);
      if (matchesOf) {
        if (options.matchesFail || options.matchesForbidden) {
          const code = options.matchesFail ? "INTERNAL_ERROR" : "FORBIDDEN";
          return reply(
            {
              error: {
                code,
                message: "x",
                details: null,
                traceId: options.matchesFail
                  ? "trace-matches-500"
                  : "trace-matches-403",
              },
            },
            options.matchesFail ? 500 : 403,
          );
        }
        return reply({
          data: options.matches ?? { orderNo: matchesOf[1], rows: [] },
        });
      }
      const timeline = /\/tracker\/orders\/(SO-[\w-]+)$/.exec(path);
      if (timeline) {
        const spec = specs.find((s) => s.orderNo === timeline[1]);
        return spec && !spec.entered
          ? reply({ data: timelineOf(spec), meta: { mock: true } })
          : notFound();
      }
      const one = /\/orders\/(SO-[\w-]+)$/.exec(path);
      if (one && options.orderFails) {
        return reply(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "x",
              details: null,
              traceId: "trace-order-500",
            },
          },
          500,
        );
      }
      if (one) {
        const spec = specs.find((s) => s.orderNo === one[1]);
        return spec ? reply({ data: detailOf(spec, masked) }) : notFound();
      }
      if (/\/workflows\/orders\/SO-[\w-]+\/flow$/.test(path)) {
        return options.flowDocuments
          ? reply({
              data: { documents: options.flowDocuments },
              meta: { mock: true },
            })
          : notFound();
      }
      if (path.endsWith("/workflows/tasks")) {
        const orderNo = url.searchParams.get("orderNo");
        const tasks = (options.tasks ?? []).filter(
          (task) => orderNo === null || task.orderNo === orderNo,
        );
        return page(tasks.slice(0, Number(url.searchParams.get("pageSize"))));
      }
      return notFound();
    }),
  );
  return calls;
}

/** The task of a person on an order, as the tasks endpoint sends it. */
export function taskOn(orderNo: string, kind: string) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    kind,
    title: kind,
    assigneeRole: "SUPPORT",
    orderNo,
    ref: null,
    status: "OPEN",
    createdAt: day(-3),
    dueAt: day(-1),
    overdue: true,
    customerName: "Beta Stores",
  };
}

export function renderAt(
  element: ReactElement,
  path: string,
  /** For a test that has the page read again. */
  client = createQueryClient(),
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={element} />
        </Routes>
      </MemoryRouter>
      {/* The shell draws the toaster on the real page. */}
      <Toaster />
    </QueryClientProvider>,
  );
}

/**
 * Opens the Filters panel, as a person does, and returns it. While it is open
 * the list behind it is out of reach, for a screen reader and for a test that
 * looks by role: `showOrders` closes it again.
 */
export async function openFilters(user: UserEvent): Promise<HTMLElement> {
  await user.click(screen.getByRole("button", { name: /^Filters/ }));
  return screen.findByRole("dialog", { name: "Filters" });
}

/** Opens or closes one of the panel's folds by its line. */
export async function pressFold(user: UserEvent, line: string): Promise<void> {
  await user.click(within(screen.getByRole("dialog")).getByText(line));
}

/** Closes the Filters panel with its own button, which counts what the filters leave. */
export async function showOrders(user: UserEvent): Promise<void> {
  await user.click(screen.getByRole("button", { name: /^Show \d+ orders?$/ }));
  await waitFor(() => {
    if (screen.queryByRole("dialog")) throw new Error("still open");
  });
}

/** The nth item of a list, or a failure that says so: the tests read lists by place. */
export function nth<T>(items: readonly T[], at: number): T {
  const item = items[at];
  if (item === undefined) throw new Error(`No item at ${String(at)}`);
  return item;
}

/** One row of the list as the screens read it, with only what a test names changed. */
export function makeRow(over: Partial<OrderRow> = {}): OrderRow {
  return {
    orderNo: "SO-0001",
    source: "sample",
    captureState: null,
    customerNo: "C-0001",
    customerName: "Alpha Traders",
    externalDocumentNo: "PO-AE-4261",
    orderDate: dateOnly(-14),
    shipmentDate: dateOnly(7),
    workflowStatus: "Waiting for payment",
    amount: amount("7960.80") as OrderRow["amount"],
    currencyCode: "USD",
    shortage: null,
    shortageCount: 0,
    status: { code: "sample-awaiting-payment", label: "Waiting for payment" },
    ownerRole: "FINANCE",
    overdue: { overdue: true, daysOverdue: 3, reason: "was due" },
    openExceptions: 0,
    toConfirm: false,
    step: 4,
    ...over,
  };
}

/**
 * Makes the window this wide and, when `coarse`, a touch screen, for the
 * hooks that ask matchMedia. It reads the width and the pointer queries the
 * list uses; any other query does not match.
 */
export function stubWindow(width: number, coarse = false) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const max = /max-width:\s*([\d.]+)px/.exec(query);
    const min = /min-width:\s*([\d.]+)px/.exec(query);
    const matches =
      (max ? width <= Number(max[1]) : true) &&
      (min ? width >= Number(min[1]) : true) &&
      (query.includes("pointer: coarse") ? coarse : true) &&
      (max !== null || min !== null || query.includes("pointer: coarse"));
    return {
      matches,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
}

/** Shows the address the router holds, so a test can read what a screen rewrote it to. */
export function LocationProbe() {
  const location = useLocation();
  return <output data-testid="address">{location.search}</output>;
}

/** `count` copies of the sample orders, each with its own number, for a list longer than a page. */
export function manySpecs(count: number): OrderSpec[] {
  return Array.from({ length: count }, (_, index) => {
    const base = nth(SPECS, index % SPECS.length);
    return {
      ...base,
      orderNo: `SO-${String(1000 + index)}`,
    };
  });
}
