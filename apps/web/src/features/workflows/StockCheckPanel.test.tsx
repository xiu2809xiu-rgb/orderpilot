import { fireEvent, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { useToastStore } from "@/components/common/toast";
import {
  getWorkflowsCheckStockMockHandler,
  getWorkflowsMyTasksMockHandler,
  getWorkflowsMyTasksResponseMock,
  getWorkflowsOrderFlowMockHandler,
  getWorkflowsOrderFlowResponseMock,
  getWorkflowsUndoStockCheckMockHandler,
} from "@/lib/api/generated/endpoints/workflows/workflows.msw";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { held } from "@/test/held";
import { lateNews } from "@/test/lateNews";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import OrderStepsPage from "./OrderStepsPage";
import { renderWorkflowPage } from "./render";

const ORDER = "SO-20261215-0003";
const LINES = [
  {
    lineNo: 1,
    itemNo: "I-0001",
    description: "Synthetic docking station",
    quantity: "40.000",
    availableStock: "12",
  },
  {
    lineNo: 2,
    itemNo: "I-0404",
    description: "Synthetic cable",
    quantity: "5.000",
    availableStock: null,
  },
];

/** A stored order the state machine runs, with its stock check open or answered. */
function flow(
  stockCoversOrder: boolean | null,
  withCheck = true,
  lines = LINES,
) {
  return getWorkflowsOrderFlowResponseMock({
    meta: { mock: false },
    data: {
      order: {
        no: ORDER,
        sellToCustomerNo: "C-0001",
        customerName: "Synthetic Customer",
        externalDocumentNo: "PO-SC-1",
        orderDate: "2026-12-15",
      },
      steps: [
        {
          key: "stock-checked",
          ownerRole: "PRODUCT_MANAGER",
          state: "current",
          optional: false,
          dueAt: null,
          completedAt: null,
          overdue: false,
        },
      ],
      timeline: [],
      documents: [],
      payment: { prepaymentPercent: "0", amountDue: null, confirmations: [] },
      pi: null,
      stockCheck: withCheck
        ? {
            stockCoversOrder,
            lines,
            cancellable: stockCoversOrder === false,
          }
        : null,
    },
  });
}

function openOrder(role: "PRODUCT_MANAGER" | "SUPPORT") {
  return renderWorkflowPage(<OrderStepsPage />, {
    role,
    route: `/workflows/orders/${ORDER}`,
    path: "/workflows/orders/:orderNo",
  });
}

const RESULT = {
  applied: true as const,
  message: "Recorded.",
  orderNo: ORDER,
  stockCoversOrder: false,
  next: "REQUEST_PO_REVISION" as const,
};

/** The person's open tasks: none, or the one to ask for a revised PO. */
function tasks(open: boolean) {
  const data = open
    ? [
        {
          id: "00000000-0000-4000-8000-000000000041",
          kind: "REQUEST_PO_REVISION" as const,
          title: "Ask the customer to revise the PO",
          assigneeRole: "SUPPORT" as const,
          orderNo: ORDER,
          ref: null,
          status: "OPEN" as const,
          createdAt: "2026-12-15T01:00:00Z",
          dueAt: "2026-12-16T01:00:00Z",
          overdue: false,
        },
      ]
    : [];
  return getWorkflowsMyTasksResponseMock({
    data,
    meta: {
      page: 1,
      pageSize: 50,
      total: data.length,
      samples: 0,
      mock: false,
    },
  });
}

describe("the stock check on an order's steps page (#251, point 4)", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces("workflows");
  });
  beforeEach(() => {
    useToastStore.setState({ items: [] });
  });

  it("shows the product manager each line beside the stock available, and passes axe", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(flow(null)));
    const { container } = openOrder("PRODUCT_MANAGER");

    expect(
      await screen.findByRole("group", {
        name: "Does the stock on hand cover this order?",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Synthetic docking station")).toBeInTheDocument();
    expect(screen.getByText("I-0001")).toBeInTheDocument();
    expect(screen.getByText("Less than ordered")).toBeInTheDocument();
    expect(screen.getByText("Not in master data")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("counts an item's stock once for all of its lines", async () => {
    const line = (lineNo: number, itemNo: string, quantity: string) => ({
      lineNo,
      itemNo,
      description: `Line ${String(lineNo)}`,
      quantity,
      availableStock: "100",
    });
    server.use(
      getWorkflowsOrderFlowMockHandler(
        flow(null, true, [
          // Each has less than 100, and the two together more.
          line(1, "I-0001", "30.000"),
          line(2, "I-0002", "100.000"),
          line(3, "I-0001", "80.000"),
        ]),
      ),
    );
    openOrder("PRODUCT_MANAGER");
    const row = async (name: string) =>
      (await screen.findByText(name)).closest("tr");
    const words = "Less than the 110 ordered in all";
    expect(await row("Line 1")).toHaveTextContent(words);
    expect(await row("Line 3")).toHaveTextContent(words);
    expect(await row("Line 2")).not.toHaveTextContent("Less than");
  });

  it("records a short answer, says the order is held, offers Undo, and moves focus to the answer", async () => {
    let answer: boolean | null = null;
    let sent: unknown = null;
    let undone = 0;
    server.use(
      http.get(`*/api/v1/workflows/orders/${ORDER}/flow`, () =>
        HttpResponse.json(flow(answer)),
      ),
      getWorkflowsCheckStockMockHandler(async ({ request }) => {
        sent = await request.json();
        answer = false;
        return { data: RESULT };
      }),
      getWorkflowsUndoStockCheckMockHandler(() => {
        undone += 1;
        answer = null;
        return {
          data: { ...RESULT, stockCoversOrder: null, next: null },
        };
      }),
    );
    openOrder("PRODUCT_MANAGER");

    fireEvent.click(
      await screen.findByRole("button", { name: "No, the stock is short" }),
    );

    const line = await screen.findByText(
      /the stock is short\. The order is held/,
    );
    expect(sent).toEqual({ stockCoversOrder: false });
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    const toast = useToastStore.getState().items.at(-1);
    expect(toast?.message).toBe(
      `Stock check on ${ORDER}: short, so the order is held`,
    );
    expect(toast?.undo).toBeTypeOf("function");

    await toast?.undo?.();
    expect(undone).toBe(1);
    expect(
      await screen.findByRole("button", { name: "Yes, it covers the order" }),
    ).toBeInTheDocument();
  });

  it("shows the ring on the answer that was given until the page has it, and the other one waits", async () => {
    const reply = held();
    let given: boolean | null = null;
    server.use(
      http.get(`*/api/v1/workflows/orders/${ORDER}/flow`, () =>
        HttpResponse.json(flow(given)),
      ),
      getWorkflowsCheckStockMockHandler(async () => {
        await reply.promise;
        given = false;
        return { data: RESULT };
      }),
    );
    openOrder("PRODUCT_MANAGER");
    const no = await screen.findByRole("button", {
      name: "No, the stock is short",
    });
    const yes = screen.getByRole("button", {
      name: "Yes, it covers the order",
    });
    const states = watchProgress(no);
    const beside = watchProgress(yes);
    lateNews();

    fireEvent.click(no);
    await waitFor(() => {
      expect(yes).toBeDisabled();
    });
    expect(no).toHaveAttribute("data-progress", "working");
    // Not switched off, so the keyboard stays on it.
    expect(no).toBeEnabled();

    reply.release();
    await waitFor(() => {
      expect(no).not.toBeInTheDocument();
    });
    expect(states).toEqual(["at rest", "working", "gone"]);
    expect(beside).toEqual(["at rest", "gone"]);
  });

  it("lets every other role read that the check waits on the product manager, with no answer to give", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(flow(null)));
    openOrder("SUPPORT");

    expect(
      await screen.findByText("Waiting on the product manager to answer."),
    ).toBeInTheDocument();
    expect(screen.getByText("Synthetic docking station")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Yes, it covers the order" }),
    ).toBeNull();
  });

  it("reads a standing answer to a role that cannot change it", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(flow(true)));
    openOrder("SUPPORT");

    expect(
      await screen.findByText(
        /the stock covers the order\. Support checks and sends the PI next/,
      ),
    ).toBeInTheDocument();
  });

  it("offers Support the request for a revised PO before the cancel while it is their task, and then the page that enters it (#228)", async () => {
    let open = true;
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false)),
      http.get("*/api/v1/workflows/tasks", () =>
        HttpResponse.json(tasks(open)),
      ),
    );
    const { container, unmount } = openOrder("SUPPORT");
    const ask = await screen.findByRole("link", {
      name: "Ask for a revised PO",
    });
    expect(ask).toHaveAttribute(
      "href",
      `/orders/${ORDER}?tab=messages&ask=revised-po`,
    );
    const cancel = screen.getByRole("button", { name: "Cancel order" });
    expect(
      ask.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // What is asked for has not come yet.
    expect(
      screen.queryByRole("link", { name: "Enter a revised PO" }),
    ).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    unmount();

    // Once they have asked, the next thing is the PO that the customer sends.
    open = false;
    const asked = openOrder("SUPPORT");
    const enter = await screen.findByRole("link", {
      name: "Enter a revised PO",
    });
    expect(enter).toHaveAttribute("href", `/orders/${ORDER}/revised-po`);
    expect(
      enter.compareDocumentPosition(
        screen.getByRole("button", { name: "Cancel order" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Ask for a revised PO" }),
    ).toBeNull();
    expect(await axeViolations(asked.container)).toEqual([]);
  });

  it("says neither before it is known whether the request is still Support's task", async () => {
    const answer = held();
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false)),
      http.get("*/api/v1/workflows/tasks", async () => {
        await answer.promise;
        return HttpResponse.json(tasks(false));
      }),
    );
    openOrder("SUPPORT");
    expect(
      await screen.findByRole("button", { name: "Cancel order" }),
    ).toBeInTheDocument();
    for (const name of ["Ask for a revised PO", "Enter a revised PO"]) {
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
    answer.release();
    expect(
      await screen.findByRole("link", { name: "Enter a revised PO" }),
    ).toBeInTheDocument();
  });

  it("offers the request to nobody else", async () => {
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false)),
      getWorkflowsMyTasksMockHandler(tasks(true)),
    );
    openOrder("PRODUCT_MANAGER");
    expect(
      await screen.findByText(/the stock is short\. The order is held/),
    ).toBeInTheDocument();
    for (const name of ["Ask for a revised PO", "Enter a revised PO"]) {
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
  });

  it("says when someone already answered, with the trace id, and a retry shows the answer", async () => {
    let answer: boolean | null = null;
    server.use(
      http.get(`*/api/v1/workflows/orders/${ORDER}/flow`, () =>
        HttpResponse.json(flow(answer)),
      ),
      http.post(`*/api/v1/workflows/orders/${ORDER}/stock-check`, () => {
        answer = true;
        return HttpResponse.json(errorBody("CONFLICT", "trace-stock-1"), {
          status: 409,
        });
      }),
    );
    openOrder("PRODUCT_MANAGER");

    fireEvent.click(
      await screen.findByRole("button", { name: "Yes, it covers the order" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("trace-stock-1");
    // The work is over, though the answer was refused.
    expect(
      screen.getByRole("button", { name: "Yes, it covers the order" }),
    ).not.toHaveAttribute("data-progress");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(/the stock covers the order\. Support checks/),
    ).toBeInTheDocument();
  });

  it("shows the refusal with its trace id when the server refuses the answer", async () => {
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(null)),
      http.post(`*/api/v1/workflows/orders/${ORDER}/stock-check`, () =>
        HttpResponse.json(errorBody("FORBIDDEN", "trace-stock-2"), {
          status: 403,
        }),
      ),
    );
    openOrder("PRODUCT_MANAGER");

    fireEvent.click(
      await screen.findByRole("button", { name: "No, the stock is short" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("trace-stock-2");
    expect(useToastStore.getState().items.at(-1)?.message).toBe(
      "The answer was not saved. Reload the page and try again.",
    );
  });

  it("shows no stock check card once the check no longer stands", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(flow(null, false)));
    openOrder("PRODUCT_MANAGER");

    expect(
      await screen.findByText("Synthetic Customer", { exact: false }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Stock check")).toBeNull();
  });
});
