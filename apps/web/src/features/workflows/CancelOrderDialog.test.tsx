import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { useToastStore } from "@/components/common/toast";
import {
  getWorkflowsCancelShortOrderMockHandler,
  getWorkflowsOrderFlowMockHandler,
  getWorkflowsOrderFlowResponseMock,
} from "@/lib/api/generated/endpoints/workflows/workflows.msw";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { held } from "@/test/held";
import { pressOnce, pressTwice } from "@/test/pressTwice";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import OrderStepsPage from "./OrderStepsPage";
import { renderWorkflowPage } from "./render";

const ORDER = "SO-20261215-0007";
const WHY = "The customer will not revise the PO";

type Step = "done" | "current" | "upcoming" | "skipped";
const step = (key: string, state: Step) => ({
  key,
  ownerRole: "SUPPORT" as const,
  state,
  optional: false,
  dueAt: null,
  completedAt: null,
  overdue: false,
});

/** A stored order held for short stock, or the same order once cancelled. */
function flow(
  cancelled: boolean,
  { cancellable = true }: { cancellable?: boolean } = {},
) {
  return getWorkflowsOrderFlowResponseMock({
    meta: { mock: false },
    data: {
      order: {
        no: ORDER,
        sellToCustomerNo: "C-0001",
        customerName: "Synthetic Customer",
        externalDocumentNo: "PO-SC-7",
        orderDate: "2026-12-15",
      },
      steps: [
        step("fields-confirmed", "done"),
        step("stock-checked", cancelled ? "skipped" : "current"),
        step("pi-sent", cancelled ? "skipped" : "upcoming"),
      ],
      timeline: [],
      documents: [],
      payment: { prepaymentPercent: "0", amountDue: null, confirmations: [] },
      pi: null,
      stockCheck: cancelled
        ? null
        : {
            stockCoversOrder: false,
            lines: [
              {
                lineNo: 1,
                itemNo: "I-0001",
                description: "Synthetic docking station",
                quantity: "40.000",
                availableStock: "12",
              },
            ],
            cancellable,
          },
      cancelled: cancelled
        ? { reason: WHY, at: "2026-12-15T03:00:00.000Z" }
        : null,
    },
  });
}

function openOrder(role: "SUPPORT" | "PRODUCT_MANAGER") {
  return renderWorkflowPage(<OrderStepsPage />, {
    role,
    route: `/workflows/orders/${ORDER}`,
    path: "/workflows/orders/:orderNo",
  });
}

/** The server's answer to a cancel that went through. */
const CANCELLED = {
  data: {
    applied: true as const,
    message: "Cancelled.",
    orderNo: ORDER,
    status: "Cancelled" as const,
  },
};

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "Cancel order" }));
  return screen.findByRole("dialog", { name: `Cancel ${ORDER}?` });
}

describe("Support's cancel of a short-stock hold (#251, point 5)", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces("workflows");
  });
  beforeEach(() => {
    useToastStore.setState({ items: [] });
  });

  it("asks why with focus on keeping the order, passes axe, and needs a reason", async () => {
    let posts = 0;
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false)),
      http.post(`*/api/v1/workflows/orders/${ORDER}/cancel`, () => {
        posts += 1;
        return HttpResponse.json({});
      }),
    );
    openOrder("SUPPORT");

    const dialog = await openDialog();

    const keep = within(dialog).getByRole("button", { name: "Keep the order" });
    await waitFor(() => {
      expect(keep).toHaveFocus();
    });
    expect(await axeViolations(dialog)).toEqual([]);
    pressOnce(
      within(dialog).getByRole("button", { name: "Hold to cancel the order" }),
    );
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Say why the order is cancelled.",
    );
    expect(
      within(dialog).getByRole("textbox", { name: "Why is it cancelled?" }),
    ).toHaveFocus();
    expect(posts).toBe(0);
  });

  it("cancels with the reason, offers no Undo, and moves focus to the notice above the cancelled steps", async () => {
    let cancelled = false;
    let sent: unknown = null;
    server.use(
      http.get(`*/api/v1/workflows/orders/${ORDER}/flow`, () =>
        HttpResponse.json(flow(cancelled)),
      ),
      getWorkflowsCancelShortOrderMockHandler(async ({ request }) => {
        sent = await request.json();
        cancelled = true;
        return CANCELLED;
      }),
    );
    openOrder("SUPPORT");
    const dialog = await openDialog();

    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Why is it cancelled?" }),
      { target: { value: `  ${WHY}  ` } },
    );
    const confirm = within(dialog).getByRole("button", {
      name: "Hold to cancel the order",
    });
    pressOnce(confirm);
    expect(confirm).toHaveAccessibleName("Press again to confirm");
    expect(sent).toBeNull();
    pressOnce(confirm);

    const notice = await screen.findByRole("region", {
      name: /^Cancelled on /,
    });
    expect(sent).toEqual({ reason: WHY });
    expect(notice).toHaveTextContent(`Reason: ${WHY}`);
    await waitFor(() => {
      expect(notice).toHaveFocus();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Stock check")).toBeNull();
    expect(screen.getAllByText("Not done: cancelled")).toHaveLength(2);
    const toast = useToastStore.getState().items.at(-1);
    expect(toast?.message).toBe(`${ORDER} is cancelled, with its open tasks.`);
    expect(toast?.undo).toBeUndefined();
  });

  it("shows the ring on the button until the dialog closes, and Keep the order waits", async () => {
    const answer = held();
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false)),
      getWorkflowsCancelShortOrderMockHandler(async () => {
        await answer.promise;
        return CANCELLED;
      }),
    );
    openOrder("SUPPORT");
    const dialog = await openDialog();
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Why is it cancelled?" }),
      { target: { value: WHY } },
    );

    const confirm = within(dialog).getByRole("button", {
      name: "Hold to cancel the order",
    });
    const seen = watchProgress(confirm);
    pressTwice(confirm);

    await waitFor(() => {
      expect(seen).toEqual(["at rest", "working"]);
    });
    expect(
      within(dialog).getByRole("button", { name: "Keep the order" }),
    ).toBeDisabled();
    answer.release();
    await waitFor(() => {
      expect(seen).toEqual(["at rest", "working", "gone"]);
    });
  });

  it("keeps the order and sends nothing when Support changes their mind", async () => {
    let posts = 0;
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false)),
      http.post(`*/api/v1/workflows/orders/${ORDER}/cancel`, () => {
        posts += 1;
        return HttpResponse.json({});
      }),
    );
    openOrder("SUPPORT");
    const dialog = await openDialog();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Keep the order" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(posts).toBe(0);
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeVisible();
  });

  it("shows a refusal in the dialog with its trace id", async () => {
    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false)),
      http.post(`*/api/v1/workflows/orders/${ORDER}/cancel`, () =>
        HttpResponse.json(errorBody("CONFLICT", "trace-cancel-1"), {
          status: 409,
        }),
      ),
    );
    openOrder("SUPPORT");
    const dialog = await openDialog();

    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Why is it cancelled?" }),
      { target: { value: WHY } },
    );
    pressTwice(
      within(dialog).getByRole("button", { name: "Hold to cancel the order" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "trace-cancel-1",
    );
    expect(useToastStore.getState().items.at(-1)?.message).toBe(
      "The order was not cancelled.",
    );
  });

  it("offers the cancel to Support only, and only while the short-stock hold alone keeps the order", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(flow(false)));
    const pm = openOrder("PRODUCT_MANAGER");
    expect(
      await screen.findByText(/the stock is short\. The order is held/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    pm.unmount();

    server.use(
      getWorkflowsOrderFlowMockHandler(flow(false, { cancellable: false })),
    );
    openOrder("SUPPORT");
    expect(
      await screen.findByText(/the stock is short\. The order is held/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
  });
});
