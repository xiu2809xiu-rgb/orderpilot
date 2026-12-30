import {
  taskSourceOf,
  type MaskedField,
  type Permission,
  type Role,
  type TrackerOrder,
  type WorkflowTask,
} from "@orderpilot/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { MemoryRouter, Route, Routes } from "react-router";
import { Toaster } from "@/components/common/Toaster";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { errorBody, sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import { server } from "@/test/server";
import HomeScreen from "./HomeScreen";

// What the home screen reads, as the real API would send it: the same shapes,
// a few rows, served by MSW. Test use only. Nothing here is typed into the
// screen itself.

export const NAMESPACES = [
  "directions",
  "directions-home",
  "directions-orders",
  "directions-parts",
  "home",
  "components",
  "common",
];

/**
 * Finds the large sentence of a part by all of its text. A record's number has
 * an element of its own there, so a search by text alone sees only the words
 * around it.
 */
export function leadSays(text: string | RegExp) {
  return (_own: string, element: Element | null): boolean => {
    if (!element?.matches("[data-home-lead]")) return false;
    const words = element.textContent;
    return typeof text === "string" ? words === text : text.test(words);
  };
}

export async function loadHomeNamespaces(): Promise<void> {
  await i18n.loadNamespaces(NAMESPACES);
}

const NOW = Date.now();
const iso = (hoursFromNow: number) =>
  new Date(NOW + hoursFromNow * 3_600_000).toISOString();

/** An amount as the server sends it to a role that may see prices. */
export function price(value: string): MaskedField {
  return {
    field: "item.unitPrice",
    classification: "confidential",
    masked: false,
    value,
    reason: null,
  };
}

/**
 * An amount as the server sends it to a role whose prices are masked, as
 * Warehouse and Logistics receive it (#275): no figure, and the reason.
 */
export const HIDDEN_PRICE: MaskedField = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};

let counter = 0;

/** A stored order's task as the API sends it. Pass only what a case is about. */
export function makeTask(overrides: Partial<WorkflowTask> = {}): WorkflowTask {
  counter += 1;
  const id = `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
  return {
    id,
    kind: "PACK_ORDER",
    title: "Pack the order",
    assigneeRole: "WAREHOUSE",
    orderNo: `SO-20261102-${String(7 + counter).padStart(4, "0")}`,
    ref: null,
    status: "OPEN",
    createdAt: iso(-48),
    dueAt: iso(-5),
    overdue: true,
    customerNo: "C-0012",
    customerName: "Synthetic Harbour Traders",
    amount: price("12340.00"),
    currencyCode: "USD",
    ...overrides,
  };
}

export function page<T>(
  items: readonly T[],
  total = items.length,
  samples = 0,
) {
  return {
    data: items,
    meta: { page: 1, pageSize: 25, total, samples, mock: true },
  };
}

const STEP_IDS = [
  "poIn",
  "stock",
  "pi",
  "payment",
  "pack",
  "documents",
  "forwarder",
  "customerTold",
  "awbAndPermit",
];

export const FLOW = {
  openOrders: 106,
  steps: STEP_IDS.map((id, index) => ({
    id,
    statuses: [`sample-${id}`],
    count: index === 1 ? 22 : 6 + index,
  })),
};

/** A tracker row as the server sends it to a role that may see prices (#291). */
export const OVERDUE_ORDER: TrackerOrder = {
  orderNo: "SO-0045",
  externalDocumentNo: "EXT-1",
  customerNo: "C-0001",
  customerName: "Kandaleya Electronics (Pvt) Ltd",
  status: { code: "sample-short", label: "Packing list differs from the PO" },
  ownerRole: "SUPPORT",
  overdue: { overdue: true, daysOverdue: 3, reason: "Late" },
  openExceptions: 1,
  shipmentDate: null,
  orderDate: "2026-10-01",
  amount: price("31406.97"),
  currencyCode: "USD",
};

export const REFUSED_EVENT = {
  sequence: 557,
  id: "00000000-0000-4000-8000-0000000000a1",
  occurredAt: iso(-1),
  actorKind: "user",
  actorUserId: null,
  actorRole: "WAREHOUSE",
  actorName: "Hafiz Rahman",
  action: "auth.refused",
  entityType: "auth",
  entityId: "x",
  summary: "Hafiz Rahman was refused viewing the audit trail",
  changes: [],
  ip: null,
  traceId: "t",
  prevHash: null,
  hash: "h",
  refusal: true,
};

export const RULES = [
  {
    id: "approvers",
    value:
      "Any one of three management approvers decides, after a coordinator routes it",
    status: "confirmed",
    screen: null,
  },
  {
    id: "approvalLimits",
    value: "None set. Limits stay a setting, off until Spectra asks for them",
    status: "open",
    screen: null,
  },
];

export interface HomeApi {
  tasks?: readonly WorkflowTask[];
  /** What the tasks list answers with instead of the rows. */
  tasksStatus?: number;
  overdue?: readonly unknown[];
  overdueTotal?: number;
  refused?: readonly unknown[];
  rules?: readonly unknown[];
  /** The status each of the three block lists answers with. */
  blockStatus?: number;
  /** What the orders in each step answer with instead of the counts. */
  flowStatus?: number;
}

/** What the screen sent, and which tasks the server now counts as done. */
export interface Served {
  calls: string[];
  done: string[];
  approved: string[];
  paid: string[];
}

/** Serves the home screen's API. The last handler answers whatever else is asked, and notes it. */
export function serveHome(api: HomeApi = {}): Served {
  const served: Served = { calls: [], done: [], approved: [], paid: [] };
  const open = () =>
    (api.tasks ?? []).filter(
      (task) =>
        !served.done.includes(task.id) &&
        !served.approved.includes(task.id) &&
        !served.paid.includes(task.orderNo ?? ""),
    );
  const fail = (status: number) =>
    HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-home-1"), { status });
  const block = (rows: readonly unknown[] | undefined, total?: number) =>
    api.blockStatus
      ? fail(api.blockStatus)
      : HttpResponse.json(page(rows ?? [], total));
  server.use(
    http.get("*/api/v1/workflows/tasks", ({ request }) => {
      served.calls.push(`GET ${new URL(request.url).pathname}`);
      if (api.tasksStatus) return fail(api.tasksStatus);
      const asked = new URL(request.url).searchParams;
      const matching =
        asked.get("overdue") === "true"
          ? open().filter((task) => task.overdue)
          : open();
      // The two sources apart, and how many samples match, as the API answers.
      const from = (source: string) =>
        matching.filter((task) => taskSourceOf(task) === source);
      const source = asked.get("source");
      const rows = source ? from(source) : matching;
      return HttpResponse.json(page(rows, rows.length, from("sample").length));
    }),
    http.post("*/api/v1/workflows/tasks/:id/complete", ({ params }) => {
      served.calls.push(`POST complete ${String(params.id)}`);
      served.done.push(String(params.id));
      return HttpResponse.json({
        data: { taskId: String(params.id), status: "DONE" },
        meta: { mock: true },
      });
    }),
    http.post("*/api/v1/workflows/tasks/:id/undo", ({ params }) => {
      served.calls.push(`POST undo ${String(params.id)}`);
      served.done = served.done.filter((id) => id !== String(params.id));
      return HttpResponse.json({
        data: { taskId: String(params.id), status: "OPEN" },
        meta: { mock: true },
      });
    }),
    http.post("*/api/v1/workflows/sprs/:recordNo/approve", ({ params }) => {
      served.calls.push(`POST approve ${String(params.recordNo)}`);
      const row = (api.tasks ?? []).find(
        (task) => task.ref?.recordNo === params.recordNo,
      );
      if (row) served.approved.push(row.id);
      return HttpResponse.json({ data: {}, meta: { mock: true } });
    }),
    http.post("*/api/v1/workflows/sprs/:recordNo/undo", ({ params }) => {
      served.calls.push(`POST undo-decision ${String(params.recordNo)}`);
      served.approved = [];
      return HttpResponse.json({ data: {}, meta: { mock: true } });
    }),
    http.post("*/api/v1/workflows/orders/:orderNo/payments", ({ params }) => {
      served.calls.push(`POST payment ${String(params.orderNo)}`);
      served.paid.push(String(params.orderNo));
      return HttpResponse.json({
        data: { paymentId: "00000000-0000-4000-8000-0000000000b1" },
        meta: { mock: true },
      });
    }),
    http.post(
      "*/api/v1/workflows/orders/:orderNo/payments/:paymentId/undo",
      ({ params }) => {
        served.calls.push(`POST undo-payment ${String(params.orderNo)}`);
        served.paid = [];
        return HttpResponse.json({ data: {}, meta: { mock: true } });
      },
    ),
    http.get("*/api/v1/tracker/flow", () => {
      served.calls.push("GET /api/v1/tracker/flow");
      if (api.flowStatus) return fail(api.flowStatus);
      return HttpResponse.json({ data: FLOW, meta: { mock: true } });
    }),
    http.get("*/api/v1/tracker/orders", ({ request }) => {
      const url = new URL(request.url);
      served.calls.push(`GET ${url.pathname}${url.search}`);
      return block(api.overdue, api.overdueTotal);
    }),
    http.get("*/api/v1/audit/events", ({ request }) => {
      const url = new URL(request.url);
      served.calls.push(`GET ${url.pathname}${url.search}`);
      return block(api.refused);
    }),
    http.get("*/api/v1/workflows/open-rules", () => {
      served.calls.push("GET /api/v1/workflows/open-rules");
      return api.blockStatus
        ? fail(api.blockStatus)
        : HttpResponse.json({ data: api.rules ?? [], meta: { mock: true } });
    }),
    http.get("*/api/v1/system/checks/status", () => {
      served.calls.push("GET /api/v1/system/checks/status");
      return HttpResponse.json({
        data: [
          { name: "database", status: "up", durationMs: 3 },
          { name: "redis", status: "up", durationMs: 4 },
        ],
      });
    }),
    http.get("*/api/v1/*", ({ request }) => {
      served.calls.push(`GET ${new URL(request.url).pathname}`);
      return HttpResponse.json(page([], 7));
    }),
  );
  return served;
}

/** Holds one answer of the tasks list back until the test lets it go. */
export function holdBack(source: "stored" | "sample"): () => void {
  const { promise, release } = held();
  server.use(
    http.get("*/api/v1/workflows/tasks", async ({ request }) => {
      const asked = new URL(request.url).searchParams.get("source");
      if (asked === source) await promise;
      // Nothing returned: the handler before this one answers.
    }),
  );
  return release;
}

/**
 * Home as the signed-in role, with the toaster the shell would draw. The browser's copy of Done today lives in
 * localStorage, which jsdom keeps from one test to the next, so it starts empty
 * unless a test says it carries on from an earlier screen (`keepDone`).
 */
export function renderHome(
  role: Role,
  options: {
    keepDone?: boolean;
    /**
     * The permissions the session holds instead of the role's defaults. Home
     * chooses its blocks by permission, so a test that is about a block says
     * which permissions it is about; the role then only says whether there is
     * an inbox.
     */
    permissions?: readonly Permission[];
  } = {},
) {
  if (!options.keepDone) localStorage.clear();
  const session = sessionFor(role);
  useSessionStore.setState({
    status: "active",
    session: options.permissions
      ? { ...session, permissions: [...options.permissions] }
      : session,
  });
  document.cookie = "op_csrf=csrf-token-1";
  // No retries: a failed request must show its error at once, not after a back-off.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          <Route path="*" element={null} />
        </Routes>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The permission sets Home's blocks are chosen by. Each is the least a session
 * needs to be given that block, plus what the screens around it read.
 */
export const HOLDING = {
  /** Manages settings and reads the audit trail: the rules, the health, the refused actions. */
  settings: ["settings.manage", "audit.read"],
  /** Reads the audit trail and does not manage settings: the refused actions. */
  auditOnly: ["audit.read", "orders.read", "tracker.read", "insights.read"],
  /** Neither: the overdue orders. */
  tracker: ["orders.read", "tracker.read", "insights.read"],
  /** Decides approvals and reads the tracker: the timeline, then the overdue orders. */
  approvals: [
    "approvals.decide",
    "orders.read",
    "tracker.read",
    "tasks.complete",
  ],
} as const satisfies Record<string, readonly Permission[]>;
