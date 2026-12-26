import { fireEvent, screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  getWorkflowsInboxTasksMockHandler,
  getWorkflowsHandedToMeMockHandler,
  getWorkflowsHandedToMeResponseMock,
  getWorkflowsInboxTasksResponseMock,
  getWorkflowsMyTasksMockHandler,
  getWorkflowsMyTasksResponseMock,
} from "@/lib/api/generated/endpoints/workflows/workflows.msw";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWorkflowPage } from "./render";
import WorkflowsPage from "./WorkflowsPage";

const NOW = "2026-11-02T01:00:00Z";
const TASK = {
  id: "00000000-0000-4000-8000-000000000001",
  kind: "ADD_SHIPPING_DOCUMENTS",
  title: "Add the air waybill",
  assigneeRole: "LOGISTICS",
  orderNo: "SO-0008",
  ref: null,
  status: "OPEN",
  createdAt: NOW,
  dueAt: NOW,
  overdue: true,
} as const;
const SPR_TASK = {
  ...TASK,
  id: "00000000-0000-4000-8000-000000000002",
  kind: "APPROVE_SPR",
  title: "Approve or reject the stock purchase requisition",
  assigneeRole: "APPROVER",
  orderNo: "SO-0005",
  ref: { recordNo: "SPR-20261102-0002", navisionNo: null },
  overdue: false,
} as const;

function page(data: unknown[]) {
  return getWorkflowsMyTasksResponseMock({
    data: data as never,
    meta: {
      page: 1,
      pageSize: 25,
      total: data.length,
      mock: true,
    },
  });
}

function handed(data: unknown[]) {
  return getWorkflowsHandedToMeResponseMock({
    data: data as never,
    meta: { page: 1, pageSize: 25, total: data.length, mock: true },
  });
}

const HANDED_TASK = {
  ...SPR_TASK,
  handedOver: { reason: "passed-on", fromName: "Rachel Goh", canAct: true },
} as const;

/** A task's amount as the server sends it (#275): the figure, or a mask and why. */
function price(value: string) {
  return {
    field: "item.unitPrice",
    classification: "confidential",
    masked: false,
    value,
    reason: null,
  } as const;
}
const HIDDEN_PRICE = {
  ...price("0"),
  masked: true,
  value: null,
  reason: "price",
} as const;

function open(
  role:
    | "APPROVER"
    | "WAREHOUSE"
    | "LOGISTICS"
    | "MANAGEMENT"
    | "PRODUCT_MANAGER"
    | "SUPPORT",
  route = "/",
) {
  return renderWorkflowPage(<WorkflowsPage />, { role, route, path: "/" });
}

describe("the task inbox", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["workflows", "directions-home", "components"]);
  });

  beforeEach(() => {
    server.use(getWorkflowsHandedToMeMockHandler(handed([])));
  });

  it("lists the caller's tasks with both record numbers and the mock labels", async () => {
    server.use(getWorkflowsMyTasksMockHandler(page([SPR_TASK, TASK])));
    const { container } = open("APPROVER");
    expect(await screen.findByText("Approve the SPR")).toBeInTheDocument();
    // Worded as Home words the task, not with the sample data's own title (#290).
    expect(
      screen.queryByText("Approve or reject the stock purchase requisition"),
    ).toBeNull();
    expect(screen.getByText("SPR-20261102-0002")).toBeInTheDocument();
    // A compact row: no "none yet" filler while Business Central has no number.
    expect(screen.queryByText(/none yet/)).toBeNull();
    expect(screen.getByText("Mock")).toBeInTheDocument();
    expect(screen.getByText("Synthetic demo data")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    // One pill holds both labels, and the count is in the title row.
    expect(
      screen.getByRole("group", { name: "Mock, Synthetic demo data" }),
    ).toBeVisible();
    const title = screen.getByRole("heading", { level: 1 }).parentElement;
    if (!title) throw new Error("the heading has no title row");
    expect(within(title).getByText("2 records")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review/ })).toHaveAttribute(
      "href",
      "/workflows/sprs/SPR-20261102-0002",
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it("leads each row with the customer and amount, quietly, with Business Central's number once it exists", async () => {
    server.use(
      getWorkflowsMyTasksMockHandler(
        page([
          {
            ...SPR_TASK,
            customerName: "Brindle Coast Imports",
            amount: price("4867.02"),
            currencyCode: "USD",
            ref: { recordNo: "SPR-20261102-0002", navisionNo: "SPR-1001" },
          },
        ]),
      ),
    );
    open("APPROVER");
    expect(
      await screen.findByText("Brindle Coast Imports"),
    ).toBeInTheDocument();
    expect(screen.getByText("USD 4,867.02")).toBeInTheDocument();
    expect(screen.getByText("SPR-1001")).toBeInTheDocument();
    // No row shouts: the page keeps its one primary action for itself.
    expect(screen.getByRole("link", { name: /Review/ })).not.toHaveClass(
      "bg-primary",
    );
  });

  // The approver tells requests apart by what they buy, not by the task's title.
  it("draws the server's mask in place of an amount the role may not see, with the reason", async () => {
    server.use(
      getWorkflowsMyTasksMockHandler(
        page([
          {
            ...TASK,
            customerName: "Brindle Coast Imports",
            amount: HIDDEN_PRICE,
            currencyCode: "USD",
          },
        ]),
      ),
    );
    // Logistics works at a desk and may not see prices. (Warehouse's touch rows show no amount at all.)
    const { container } = open("LOGISTICS");
    const row = (await screen.findByText("Brindle Coast Imports")).closest(
      "li",
    );
    if (!(row instanceof HTMLElement)) throw new Error("No row");
    expect(within(row).getByRole("img", { name: "Hidden" })).toBeVisible();
    fireEvent.click(
      within(row).getByRole("button", { name: "Why is this hidden?" }),
    );
    expect(
      await screen.findByText(
        "Prices are hidden unless your role works with pricing.",
      ),
    ).toBeInTheDocument();
    expect(row).not.toHaveTextContent("USD");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says what an SPR would buy, flags under a month of stock, and says when it is due today", async () => {
    server.use(
      getWorkflowsMyTasksMockHandler(
        page([
          {
            ...SPR_TASK,
            customerName: "Brindle Coast Imports",
            dueAt: new Date().toISOString(),
            spr: {
              itemNo: "I-0292",
              itemDescription: "Vertiv Rack Rail Kit",
              quantity: "90.00",
              monthsOfCover: "0.4",
            },
          },
        ]),
      ),
    );
    open("APPROVER");
    expect(
      await screen.findByText("90 × Vertiv Rack Rail Kit"),
    ).toBeInTheDocument();
    expect(screen.getByText("Under a month of stock")).toBeInTheDocument();
    expect(screen.getByText("Due today")).toBeInTheDocument();
    expect(screen.queryByText(SPR_TASK.title)).toBeNull();
    // One name for the page, as in the sidebar.
    expect(
      screen.getByRole("heading", { level: 1, name: "My tasks" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Waiting on you")).toBeInTheDocument();
  });

  it("shows an SPR handed to this person above their inbox, saying why", async () => {
    server.use(
      getWorkflowsHandedToMeMockHandler(handed([HANDED_TASK])),
      getWorkflowsMyTasksMockHandler(page([TASK])),
    );
    const { container } = open("APPROVER");
    expect(
      await screen.findByRole("region", { name: "Waiting for you" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Rachel Goh passed this on to you, because it is above their limit.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review/ })).toHaveAttribute(
      "href",
      "/workflows/sprs/SPR-20261102-0002",
    );
    expect(screen.queryByText(/Your role cannot/)).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("reaches a role with no inbox of its own", async () => {
    server.use(
      getWorkflowsHandedToMeMockHandler(
        handed([
          {
            ...HANDED_TASK,
            handedOver: {
              reason: "substitute",
              fromName: "Rachel Goh",
              canAct: false,
            },
          },
        ]),
      ),
      getWorkflowsInboxTasksMockHandler(
        getWorkflowsInboxTasksResponseMock({
          data: [],
          meta: { page: 1, pageSize: 25, total: 0, mock: true },
        }),
      ),
    );
    open("MANAGEMENT");
    expect(
      await screen.findByText(/You are standing in for Rachel Goh\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your role cannot decide this yet/),
    ).toBeInTheDocument();
  });

  it("offers no link to a page the person's role would be refused", async () => {
    server.use(
      getWorkflowsHandedToMeMockHandler(
        handed([
          {
            ...HANDED_TASK,
            handedOver: {
              reason: "substitute",
              fromName: "Rachel Goh",
              canAct: false,
            },
          },
        ]),
      ),
      getWorkflowsMyTasksMockHandler(page([])),
    );
    open("WAREHOUSE");
    expect(
      await screen.findByText(/Your role cannot open or decide this yet/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Review/ }),
    ).not.toBeInTheDocument();
  });

  it("shows nothing extra when nothing has been handed over", async () => {
    server.use(getWorkflowsMyTasksMockHandler(page([TASK])));
    open("APPROVER");
    await screen.findByText("Add the shipping documents");
    expect(screen.queryByText("Waiting for you")).not.toBeInTheDocument();
  });

  it("says so when the handed tasks cannot be loaded, because one may be waiting", async () => {
    server.use(
      getWorkflowsMyTasksMockHandler(page([TASK])),
      http.get("*/api/v1/workflows/tasks/handed-to-me", () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-handed-1"), {
          status: 500,
        }),
      ),
    );
    open("APPROVER");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "trace-handed-1",
    );
    expect(
      await screen.findByText("Add the shipping documents"),
    ).toBeInTheDocument();
  });

  it("opens an order's own page, as Home does, and a payment's form on the steps page (#290)", async () => {
    const PAY = {
      ...TASK,
      id: "00000000-0000-4000-8000-000000000003",
      kind: "CONFIRM_PAYMENT",
      title: "Confirm the prepayment",
      assigneeRole: "FINANCE",
      orderNo: "SO-0009",
    } as const;
    server.use(getWorkflowsMyTasksMockHandler(page([TASK, PAY])));
    open("APPROVER");
    expect(
      await screen.findByRole("link", { name: /Open order/ }),
    ).toHaveAttribute("href", "/orders/SO-0008");
    expect(
      screen.getByRole("link", { name: /Enter payment details/ }),
    ).toHaveAttribute("href", "/workflows/orders/SO-0009");
  });

  it.each([
    ["PRODUCT_MANAGER", "CHECK_STOCK", "Check the stock"],
    ["SUPPORT", "REQUEST_PO_REVISION", "Ask the customer to revise the PO"],
  ] as const)(
    "opens the order's steps page from %s's %s task",
    async (role, kind, title) => {
      server.use(
        getWorkflowsMyTasksMockHandler(
          page([
            {
              ...TASK,
              id: "00000000-0000-4000-8000-000000000031",
              kind,
              title,
              assigneeRole: role,
              orderNo: "SO-20261215-0003",
            },
          ]),
        ),
      );
      open(role);
      expect(
        await screen.findByRole("link", { name: /Open order/ }),
      ).toHaveAttribute("href", "/workflows/orders/SO-20261215-0003");
    },
  );

  it("gives the warehouse big touch targets", async () => {
    server.use(getWorkflowsMyTasksMockHandler(page([TASK])));
    open("WAREHOUSE");
    const action = await screen.findByRole("link", { name: /Open order/ });
    // 44 px, and full width on a narrow tablet so it is easy to hit.
    expect(action.className).toContain("min-h-11");
    expect(action.className).toContain("w-full");
    // Bigger, not louder: the page keeps its one primary action for itself.
    expect(action).not.toHaveClass("bg-primary");
  });

  it("says nothing is overdue and offers all tasks again", async () => {
    server.use(
      getWorkflowsMyTasksMockHandler(({ request }) =>
        new URL(request.url).searchParams.get("overdue") === "true"
          ? page([])
          : page([TASK]),
      ),
    );
    open("APPROVER");
    await screen.findByText("Add the shipping documents");
    fireEvent.click(screen.getByRole("switch", { name: "Overdue only" }));
    expect(await screen.findByText("No tasks waiting")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all tasks" }));
    expect(
      await screen.findByText("Add the shipping documents"),
    ).toBeInTheDocument();
  });

  it("shows the error with its trace id and retries", async () => {
    let calls = 0;
    server.use(
      http.get("*/api/v1/workflows/tasks", () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-inbox-1"), {
              status: 500,
            })
          : HttpResponse.json(page([TASK]));
      }),
    );
    open("APPROVER");
    expect(await screen.findByRole("alert")).toHaveTextContent("trace-inbox-1");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Add the shipping documents"),
    ).toBeInTheDocument();
  });

  it("shows permission denied when the server refuses", async () => {
    server.use(
      http.get("*/api/v1/workflows/tasks", () =>
        HttpResponse.json(errorBody("FORBIDDEN"), { status: 403 }),
      ),
    );
    open("APPROVER");
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeInTheDocument();
  });

  it("lets a role that oversees pick whose inbox to open", async () => {
    const asked: string[] = [];
    server.use(
      getWorkflowsInboxTasksMockHandler(({ params }) => {
        asked.push(params.role);
        return getWorkflowsInboxTasksResponseMock({
          data: [TASK] as never,
          meta: {
            page: 1,
            pageSize: 25,
            total: 1,
            mock: true,
          },
        });
      }),
    );
    open("MANAGEMENT", "/?role=LOGISTICS");
    await screen.findByText("Add the shipping documents");
    const group = screen.getByRole("group", { name: "Show the inbox of" });
    fireEvent.click(within(group).getByRole("button", { name: "Warehouse" }));
    await screen.findByText("Tasks for Warehouse");
    expect(asked).toContain("LOGISTICS");
    expect(asked).toContain("WAREHOUSE");
  });

  // The picker is an extra choice for a role that has an inbox of its own and may
  // also read the others: it must not take the person away from their own tasks.
  it("opens its own inbox first for a role that holds an inbox and may read any", async () => {
    const asked: string[] = [];
    server.use(
      getWorkflowsMyTasksMockHandler(page([SPR_TASK])),
      getWorkflowsInboxTasksMockHandler(({ params }) => {
        asked.push(params.role);
        return getWorkflowsInboxTasksResponseMock({
          data: [TASK] as never,
          meta: { page: 1, pageSize: 25, total: 1, mock: true },
        });
      }),
    );
    renderWorkflowPage(<WorkflowsPage />, {
      role: "APPROVER",
      route: "/",
      path: "/",
      extraPermissions: ["workflows.inboxes.any"],
    });
    expect(await screen.findByText("Approve the SPR")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "My tasks" }),
    ).toBeInTheDocument();
    expect(asked).toEqual([]);
    const group = screen.getByRole("group", { name: "Show the inbox of" });
    expect(
      within(group).getByRole("button", { name: "Management approver" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(group).getByRole("button", { name: "Logistics" }));
    expect(
      await screen.findByText("Add the shipping documents"),
    ).toBeInTheDocument();
    expect(asked).toEqual(["LOGISTICS"]);
  });
});
