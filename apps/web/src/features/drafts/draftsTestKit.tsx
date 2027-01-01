// Test-only: the order page's tabs on Messages, with the drafts API faked at
// the network and kept in memory, so a change shows in the next read.
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import type {
  Draft,
  ErrorCode,
  FieldIssue,
  Permission,
  Role,
  SalesOrderDetail,
  WorkflowTask,
} from "@orderpilot/shared";
import { Toaster } from "@/components/common/Toaster";
import { OrderTabs } from "@/features/directions/screens/order/OrderTabs";
import { untracked } from "@/features/directions/screens/order/untracked";
import {
  ORDER,
  submittedDetail,
} from "@/features/directions/screens/order/versions/versionsTestKit";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";

export { ORDER, submittedDetail };

/** The words the order page has loaded before this tab is opened. Not `drafts`. */
export async function loadPageWords(): Promise<void> {
  await i18n.loadNamespaces([
    "directions-orders",
    "directions-parts",
    "common",
  ]);
}

export function draft(over: Partial<Draft> = {}): Draft {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    kind: "CUSTOMER_ORDER_UPDATE",
    subjectType: "ORDER",
    subjectNo: ORDER,
    customerNo: "C-0001",
    recipient: "c-0001@customers.example.test",
    subject: "Update on your order PO-7731",
    body: "Hello,\n\nYour order is being packed.\n\nKind regards",
    origin: "PERSON",
    quantitiesNow: null,
    ai: null,
    status: "DRAFT",
    version: 3,
    draftedById: "00000000-0000-4000-8000-000000000004",
    draftedByName: "Sara Tan",
    draftedAt: "2026-11-09T02:00:00.000Z",
    editedById: null,
    editedByName: null,
    editedAt: null,
    discardedById: null,
    discardedByName: null,
    discardedAt: null,
    discardReason: null,
    sentById: null,
    sentByName: null,
    sentAt: null,
    sentMessageId: null,
    createdAt: "2026-11-09T02:00:00.000Z",
    updatedAt: "2026-11-09T02:00:00.000Z",
    ...over,
  };
}

export const aiDraft = (over: Partial<Draft> = {}): Draft =>
  draft({
    origin: "AI",
    ai: {
      provider: "mock",
      model: "mock-1",
      mock: true,
      promptVersion: "1",
      traceId: "t",
    },
    ...over,
  });

/** Support's task on the order: ask the customer for a revised PO. */
export const requestTask = (
  over: Partial<WorkflowTask> = {},
): WorkflowTask => ({
  id: "44444444-4444-4444-8444-444444444444",
  kind: "REQUEST_PO_REVISION",
  title: "Ask the customer to revise the PO",
  assigneeRole: "SUPPORT",
  orderNo: ORDER,
  ref: null,
  status: "OPEN",
  createdAt: "2026-11-09T01:00:00.000Z",
  dueAt: "2026-11-10T01:00:00.000Z",
  overdue: false,
  ...over,
});

/** Holds the fake server's answers back until the test opens it. */
export function gate(): { hold: Promise<void>; open: () => void } {
  let release: () => void = () => undefined;
  const hold = new Promise<void>((done) => {
    release = done;
  });
  return {
    hold,
    open: () => {
      release();
    },
  };
}

/** A refusal in the envelope, or "network" for no answer at all. */
export type Failure =
  "network" | { status: number; code: ErrorCode; details?: FieldIssue[] };

export interface DraftsApi {
  drafts?: Draft[];
  /** The person's open tasks. A completed one goes. */
  tasks?: WorkflowTask[];
  detail?: SalesOrderDetail;
  sendingEnabled?: boolean;
  total?: number;
  fail?: Partial<
    Record<
      "list" | "create" | "update" | "send" | "discard" | "complete",
      Failure
    >
  >;
  /** Each write waits for this before it answers. */
  hold?: Promise<void>;
}

export interface DraftsRequests {
  lists: string[];
  created: unknown[];
  updated: unknown[];
  sent: unknown[];
  discarded: unknown[];
  /** The ids of the tasks that were completed, refused ones too. */
  completed: string[];
}

const refusal = (failure: Failure) =>
  failure === "network"
    ? HttpResponse.error()
    : HttpResponse.json(
        {
          error: {
            code: failure.code,
            message: "The server's own words.",
            details: failure.details ?? null,
            traceId: "trace-drafts-1",
          },
        },
        { status: failure.status },
      );

/**
 * Serves the drafts of one order. `api` stays live: a test may change its
 * drafts or what fails between two presses.
 */
export function serveDrafts(api: DraftsApi = {}): DraftsRequests {
  api.drafts ??= [];
  api.fail ??= {};
  const requests: DraftsRequests = {
    lists: [],
    created: [],
    updated: [],
    sent: [],
    discarded: [],
    completed: [],
  };
  const held = () => api.drafts ?? [];
  const change = (id: unknown, over: Partial<Draft>): Draft => {
    api.drafts = held().map((row) =>
      row.id === id ? { ...row, version: row.version + 1, ...over } : row,
    );
    return held().find((row) => row.id === id) ?? draft();
  };
  server.use(
    http.get("*/api/v1/orders/:orderNo", () =>
      HttpResponse.json({ data: api.detail ?? submittedDetail() }),
    ),
    http.get("*/api/v1/workflows/tasks", ({ request }) => {
      const asked = new URL(request.url).searchParams;
      const orderNo = asked.get("orderNo");
      const pageSize = Number(asked.get("pageSize"));
      const all = (api.tasks ?? []).filter(
        (one) => orderNo === null || one.orderNo === orderNo,
      );
      return HttpResponse.json({
        data: all.slice(0, pageSize),
        meta: { page: 1, pageSize, total: all.length, mock: true },
      });
    }),
    http.post("*/api/v1/workflows/tasks/:id/complete", ({ params }) => {
      requests.completed.push(String(params.id));
      if (api.fail?.complete) return refusal(api.fail.complete);
      api.tasks = api.tasks?.filter((one) => one.id !== params.id);
      return HttpResponse.json({ data: { applied: true, message: "Done." } });
    }),
    http.get("*/api/v1/drafts", ({ request }) => {
      requests.lists.push(new URL(request.url).search);
      if (api.fail?.list) return refusal(api.fail.list);
      return HttpResponse.json({
        data: held(),
        meta: {
          page: 1,
          pageSize: 50,
          total: api.total ?? held().length,
          sendingEnabled: api.sendingEnabled ?? true,
        },
      });
    }),
    http.get("*/api/v1/drafts/:id", ({ params }) =>
      HttpResponse.json({ data: held().find((row) => row.id === params.id) }),
    ),
    http.post("*/api/v1/drafts", async ({ request }) => {
      const body = (await request.json()) as Pick<Draft, "kind"> & {
        mode: "ai" | "blank";
      };
      requests.created.push(body);
      await api.hold;
      if (api.fail?.create) return refusal(api.fail.create);
      const made = (body.mode === "ai" ? aiDraft : draft)({
        id: `22222222-2222-4222-8222-${String(held().length).padStart(12, "0")}`,
        kind: body.kind,
        version: 1,
        subject: `Made ${body.mode}`,
      });
      api.drafts = [made, ...held()];
      return HttpResponse.json({ data: made }, { status: 201 });
    }),
    http.patch("*/api/v1/drafts/:id", async ({ params, request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      requests.updated.push(body);
      await api.hold;
      if (api.fail?.update) return refusal(api.fail.update);
      const over = Object.fromEntries(
        Object.entries(body).filter(([name]) => name !== "version"),
      );
      return HttpResponse.json({
        data: change(params.id, {
          ...over,
          editedById: "00000000-0000-4000-8000-000000000004",
          editedByName: "Sara Tan",
          editedAt: "2026-11-09T03:00:00.000Z",
        }),
      });
    }),
    http.post("*/api/v1/drafts/:id/send", async ({ params, request }) => {
      requests.sent.push(await request.json());
      await api.hold;
      if (api.fail?.send) return refusal(api.fail.send);
      return HttpResponse.json({
        data: change(params.id, {
          status: "SENT",
          sentById: "00000000-0000-4000-8000-000000000004",
          sentByName: "Sara Tan",
          sentAt: "2026-11-09T04:00:00.000Z",
          sentMessageId: "<m@example.test>",
        }),
      });
    }),
    http.post("*/api/v1/drafts/:id/discard", async ({ params, request }) => {
      const body = (await request.json()) as { reason?: string };
      requests.discarded.push(body);
      await api.hold;
      if (api.fail?.discard) return refusal(api.fail.discard);
      return HttpResponse.json({
        data: change(params.id, {
          status: "DISCARDED",
          discardedById: "00000000-0000-4000-8000-000000000004",
          discardedByName: "Sara Tan",
          discardedAt: "2026-11-09T05:00:00.000Z",
          discardReason: body.reason ?? null,
        }),
      });
    }),
  );
  return requests;
}

function Tabs() {
  const detail = submittedDetail();
  return (
    <OrderTabs
      orderNo={ORDER}
      detail={detail}
      timeline={untracked(detail)}
      toConfirm={false}
      inWorkflow={false}
      typedHere
    />
  );
}

/** The order's tabs at an address, for a role, or for a role with the permissions given. */
export function renderMessages({
  role = "SUPPORT",
  permissions,
  search = "?tab=messages",
}: { role?: Role; permissions?: Permission[]; search?: string } = {}) {
  const session = sessionFor(role);
  useSessionStore.setState({
    status: "active",
    session: permissions ? { ...session, permissions } : session,
  });
  const router = createMemoryRouter(
    [
      { path: "/orders/:orderNo", element: <Tabs /> },
      { path: "*", element: <p data-testid="another-page" /> },
    ],
    { initialEntries: [`/orders/${ORDER}${search}`] },
  );
  const queries = createQueryClient();
  const view = render(
    <QueryClientProvider client={queries}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );
  return { ...view, router, queries };
}
