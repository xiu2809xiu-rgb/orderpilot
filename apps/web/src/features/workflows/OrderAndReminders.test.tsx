import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  getWorkflowsConfirmPaymentMockHandler,
  getWorkflowsConfirmPaymentResponseMock,
  getWorkflowsInboxRemindersMockHandler,
  getWorkflowsMyRemindersMockHandler,
  getWorkflowsMyRemindersResponseMock,
  getWorkflowsNoticesForMeMockHandler,
  getWorkflowsNoticesForMeResponseMock,
  getWorkflowsOrderFlowMockHandler,
  getWorkflowsOrderFlowResponseMock,
} from "@/lib/api/generated/endpoints/workflows/workflows.msw";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { headBlocks } from "@/test/headBlocks";
import { holdBack } from "@/test/holdBack";
import { useToastStore } from "@/components/common/toast";
import { anyFormDirty } from "@/lib/dirty-forms";
import { choose, rowsOf } from "@/test/choose";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import OrderStepsPage from "./OrderStepsPage";
import { renderWorkflowPage } from "./render";
import RemindersPage from "./RemindersPage";

/** What went out to the person, about stored orders and about samples, as the route answers for each. */
function sentToMe({
  stored = [],
  sample = [],
}: {
  stored?: readonly unknown[];
  sample?: readonly unknown[];
}) {
  return getWorkflowsNoticesForMeMockHandler(({ request }) => {
    const source = new URL(request.url).searchParams.get("source");
    const data = source === "sample" ? sample : stored;
    return getWorkflowsNoticesForMeResponseMock({
      data: data as never,
      meta: {
        page: 1,
        pageSize: 200,
        total: data.length,
        samples: sample.length,
        mock: source !== "stored",
      },
    });
  });
}

const NOTICE = {
  id: "00000000-0000-4000-8000-000000000099",
  kind: "ESCALATION",
  orderNo: "SO-20261102-0005",
  ref: null,
  taskKind: "CONFIRM_PAYMENT",
  dueAt: "2026-11-02T01:00:00.000Z",
  sentAt: "2026-11-02T05:00:00.000Z",
} as const;
const SPR_NOTICE = {
  ...NOTICE,
  orderNo: null,
  ref: { recordNo: "SPR-20270104-0007", navisionNo: null },
  taskKind: "HAND_BACK_SPR",
} as const;
const SAMPLE_NOTICE = {
  ...NOTICE,
  id: "00000000-0000-4000-8000-000000000098",
  orderNo: "SO-0005",
  taskKind: "APPROVE_SPR",
} as const;

// A sample's flow, so `meta.mock` is set, not left to the generated mock's coin toss.
const FLOW = getWorkflowsOrderFlowResponseMock({
  meta: { mock: true },
  data: {
    // No PI sent: set here, not left to the generated mock.
    pi: null,
    order: {
      no: "SO-0004",
      sellToCustomerNo: "C-0004",
      customerName: "Quillon Harbour Traders",
      externalDocumentNo: "PO-PK-4121",
      orderDate: "2026-10-29",
    },
    steps: [
      {
        key: "po-received",
        ownerRole: "SUPPORT",
        state: "done",
        optional: false,
        dueAt: "2026-10-29T09:00:00Z",
        completedAt: "2026-10-29T08:00:00Z",
        overdue: false,
      },
      {
        key: "payment-confirmed",
        ownerRole: "FINANCE",
        state: "current",
        optional: false,
        dueAt: "2026-11-06T09:00:00Z",
        completedAt: null,
        overdue: false,
      },
    ],
    timeline: [
      {
        id: "00000000-0000-4000-8000-0000000000a1",
        at: "2026-10-29T01:00:00Z",
        kind: "order.received",
        actor: { kind: "system", name: "OrderPilot" },
        summary: "PO PO-PK-4121 received for SO-0004",
      },
    ],
    documents: [],
    payment: {
      prepaymentPercent: "50",
      amountDue: {
        field: "item.unitPrice",
        classification: "confidential",
        masked: false,
        value: "2500.00",
        reason: null,
      },
      confirmations: [],
    },
  },
});

function openOrder(role: "FINANCE" | "SUPPORT" | "WAREHOUSE") {
  return renderWorkflowPage(<OrderStepsPage />, {
    role,
    route: "/orders/SO-0004",
    path: "/orders/:orderNo",
  });
}

describe("an order's steps and timeline", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["workflows", "directions-home"]);
  });

  it("names the order at once, and keeps the place of its label and its line", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(FLOW));
    const letGo = holdBack("*/api/v1/workflows/*");
    openOrder("SUPPORT");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(
      "SO-0004",
    );
    const [label, line, ...more] = headBlocks();
    expect(label?.textContent).toBe("Synthetic demo data");
    expect(line).toHaveClass("dx-page-intro");
    expect(more).toEqual([]);
    letGo();
    expect(await screen.findByText("Payment confirmed")).toBeInTheDocument();
    expect(headBlocks()).toEqual([]);
  });

  it("shows the steps, the current one marked, the timeline and the payment", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(FLOW));
    const { container } = openOrder("SUPPORT");
    expect(await screen.findByText("Payment confirmed")).toBeInTheDocument();
    expect(screen.getByText("Waiting here")).toBeInTheDocument();
    expect(
      screen.getByText("PO PO-PK-4121 received for SO-0004"),
    ).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("2,500.00 USD")).toBeInTheDocument();
    expect(screen.getByText("Mock")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it.each([
    ["upcoming", "50", "Not due yet"],
    ["upcoming", "0", "None outstanding"],
    ["done", "50", "None outstanding"],
  ] as const)(
    "with the payment step %s, a prepayment of %s percent and no amount due, says %s",
    async (state, prepaymentPercent, words) => {
      server.use(
        getWorkflowsOrderFlowMockHandler({
          ...FLOW,
          data: {
            ...FLOW.data,
            steps: FLOW.data.steps.map((step) =>
              step.key === "payment-confirmed" ? { ...step, state } : step,
            ),
            payment: { prepaymentPercent, amountDue: null, confirmations: [] },
          },
        }),
      );
      openOrder("SUPPORT");
      expect(await screen.findByText(words)).toBeInTheDocument();
    },
  );

  it("draws a payment figure and reference the server hid as masks, and puts no number in the page (#275)", async () => {
    const hidden = {
      field: "item.unitPrice",
      classification: "confidential",
      masked: true,
      value: null,
      reason: "price",
    } as const;
    server.use(
      getWorkflowsOrderFlowMockHandler({
        ...FLOW,
        data: {
          ...FLOW.data,
          payment: {
            prepaymentPercent: "50",
            amountDue: hidden,
            confirmations: [
              {
                id: "00000000-0000-4000-8000-0000000000b1",
                orderNo: "SO-0004",
                paymentType: "prepayment",
                amount: hidden,
                currencyCode: "USD",
                reference: hidden,
                paidOn: "2026-11-02",
                confirmedAt: "2026-11-02T03:00:00.000Z",
                confirmedBy: "Finance demo",
              },
            ],
          },
        },
      }),
    );
    const { container } = openOrder("WAREHOUSE");
    // The amount due, the confirmed amount and the bank reference.
    expect(
      await screen.findAllByRole("button", { name: /hidden|reason|price/i }),
    ).toHaveLength(3);
    expect(screen.queryByText(/2,500|2500/)).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d{1,3}(,\d{3})*\.\d{2} (USD)/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers the payment form only to a role that can confirm, and offers Undo once it is confirmed", async () => {
    const sent: unknown[] = [];
    server.use(
      getWorkflowsOrderFlowMockHandler(FLOW),
      getWorkflowsConfirmPaymentMockHandler(async ({ request }) => {
        sent.push(await request.json());
        return getWorkflowsConfirmPaymentResponseMock();
      }),
    );
    openOrder("FINANCE");
    await screen.findByText("Confirm a payment");
    fireEvent.click(screen.getByRole("button", { name: "Confirm payment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Fill in every");
    fireEvent.change(screen.getByLabelText("Amount (USD)"), {
      target: { value: "1250.00" },
    });
    fireEvent.change(screen.getByLabelText("Bank reference"), {
      target: { value: "TT-1" },
    });
    fireEvent.change(screen.getByLabelText("Paid on"), {
      target: { value: "2026-11-02" },
    });
    const confirm = screen.getByRole("button", { name: "Confirm payment" });
    const states = watchProgress(confirm);
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(useToastStore.getState().items.at(-1)?.kind).toBe("done");
    });
    expect(useToastStore.getState().items.at(-1)?.undo).toBeTypeOf("function");
    // The form stays, so its button says that the payment is recorded.
    await waitFor(() => {
      expect(states).toEqual(["at rest", "working", "done"]);
    });
    // Once, and not while a value was missing.
    expect(sent).toEqual([
      {
        paymentType: "prepayment",
        amount: "1250.00",
        currencyCode: "USD",
        reference: "TT-1",
        paidOn: "2026-11-02",
      },
    ]);
  });

  it("sends the type of payment that was chosen", async () => {
    const sent: unknown[] = [];
    server.use(
      getWorkflowsOrderFlowMockHandler(FLOW),
      getWorkflowsConfirmPaymentMockHandler(async ({ request }) => {
        sent.push(await request.json());
        return getWorkflowsConfirmPaymentResponseMock();
      }),
    );
    openOrder("FINANCE");
    const field = await screen.findByRole("combobox", { name: "Payment type" });
    expect(field).toHaveTextContent(/^Prepayment$/);
    const user = userEvent.setup();
    expect(await rowsOf(user, field)).toEqual([
      "Prepayment",
      "Deposit",
      "Balance",
      "Full payment",
    ]);
    await user.keyboard("{Escape}");
    await choose(user, field, "Balance");
    expect(field).toHaveTextContent(/^Balance$/);
    await user.type(screen.getByLabelText("Amount (USD)"), "1250.00");
    await user.type(screen.getByLabelText("Bank reference"), "TT-1");
    fireEvent.change(screen.getByLabelText("Paid on"), {
      target: { value: "2026-11-02" },
    });
    await user.click(screen.getByRole("button", { name: "Confirm payment" }));
    await waitFor(() => {
      expect(sent).toEqual([
        expect.objectContaining({ paymentType: "balance", amount: "1250.00" }),
      ]);
    });
  });

  it("counts a payment as unsaved from the first figure until it is confirmed, and again when the next one is typed", async () => {
    server.use(
      getWorkflowsOrderFlowMockHandler(FLOW),
      getWorkflowsConfirmPaymentMockHandler(),
    );
    openOrder("FINANCE");
    await screen.findByText("Confirm a payment");
    const type = (label: string, value: string) => {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    };
    expect(anyFormDirty()).toBe(false);
    type("Paid on", "2026-11-02");
    expect(anyFormDirty()).toBe(true);
    type("Paid on", "");
    type("Amount (USD)", "1250.00");
    expect(anyFormDirty()).toBe(true);
    type("Bank reference", "TT-1");
    type("Paid on", "2026-11-02");
    fireEvent.click(screen.getByRole("button", { name: "Confirm payment" }));
    // The form still shows the payment it has sent, and nothing would be lost with it.
    await waitFor(() => {
      expect(anyFormDirty()).toBe(false);
    });
    expect(screen.getByLabelText("Bank reference")).toHaveValue("TT-1");
    type("Bank reference", "TT-2");
    expect(anyFormDirty()).toBe(true);
    // An empty form holds nothing either.
    type("Amount (USD)", "");
    type("Bank reference", "");
    type("Paid on", "");
    expect(anyFormDirty()).toBe(false);
  });

  it("puts the payment card before the steps for a role that can confirm, and after them for the rest", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(FLOW));
    const finance = openOrder("FINANCE");
    const pay = await finance.findByRole("heading", { name: "Payment" });
    const steps = finance.getByRole("heading", { name: "Steps" });
    // Document order, not only looks: a keyboard reaches the card first too.
    expect(
      pay.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    finance.unmount();
    const support = openOrder("SUPPORT");
    const payLate = await support.findByRole("heading", { name: "Payment" });
    const stepsFirst = support.getByRole("heading", { name: "Steps" });
    expect(
      stepsFirst.compareDocumentPosition(payLate) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("hides the payment form from a role that cannot confirm", async () => {
    server.use(getWorkflowsOrderFlowMockHandler(FLOW));
    openOrder("SUPPORT");
    await screen.findByText("Payment confirmed");
    expect(screen.queryByText("Confirm a payment")).not.toBeInTheDocument();
  });

  it("says when the order is not in the sample data", async () => {
    server.use(
      http.get("*/api/v1/workflows/orders/:orderNo/flow", () =>
        HttpResponse.json(errorBody("NOT_FOUND"), { status: 404 }),
      ),
    );
    openOrder("SUPPORT");
    expect(
      await screen.findByText("This order is not in the sample data"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to My tasks" }),
    ).toHaveAttribute("href", "/workflows");
  });
});

describe("reminders", () => {
  beforeEach(() => {
    server.use(sentToMe({}));
  });

  beforeAll(async () => {
    await i18n.loadNamespaces(["workflows", "directions-home"]);
  });

  /** The samples' reminders. A stored order has none in this list yet. */
  const reminders = getWorkflowsMyRemindersResponseMock({
    data: [
      {
        id: "00000000-0000-4000-8000-0000000000b1",
        kind: "SHIPPING_DOCUMENT_MISSING",
        stage: "escalated",
        orderNo: "SO-0008",
        message: "The air waybill for SO-0008 is still missing.",
        toRole: "LOGISTICS",
        dueAt: "2026-10-30T09:00:00Z",
        remindAt: "2026-10-31T01:00:00Z",
        escalatesAt: null,
        escalatedTo: "APPROVER",
      },
    ],
    meta: { page: 1, pageSize: 100, total: 1, samples: 1, mock: true },
  });
  const none = getWorkflowsMyRemindersResponseMock({
    data: [],
    meta: { page: 1, pageSize: 100, total: 0, samples: 0, mock: true },
  });

  it("counts what was sent about stored orders, as the bell does, and names the samples' reminders apart (#703, #755)", async () => {
    const [first] = reminders.data;
    if (!first) throw new Error("no reminder");
    server.use(
      sentToMe({ stored: [NOTICE] }),
      getWorkflowsMyRemindersMockHandler(({ request }) => {
        expect(new URL(request.url).searchParams.get("source")).toBe("sample");
        return {
          data: [
            { ...first, id: "00000000-0000-4000-8000-0000000000b2" },
            { ...first, id: "00000000-0000-4000-8000-0000000000b3" },
          ],
          meta: { ...reminders.meta, total: 2, samples: 2 },
        };
      }),
    );
    const { container } = renderWorkflowPage(<RemindersPage />, {
      role: "LOGISTICS",
      route: "/",
      path: "/",
    });
    const samples = await screen.findByRole("region", { name: "Samples" });
    expect(await within(samples).findAllByRole("listitem")).toHaveLength(2);
    const sent = screen.getByRole("region", { name: "Sent to you" });
    expect(within(sent).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("1 record")).toBeInTheDocument();
    expect(screen.getByText("2 samples")).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps the place of its numbers and its label until the reminders are there", async () => {
    server.use(
      sentToMe({ stored: [NOTICE] }),
      getWorkflowsMyRemindersMockHandler(reminders),
    );
    const letGo = holdBack("*/api/v1/workflows/*");
    renderWorkflowPage(<RemindersPage />, {
      role: "LOGISTICS",
      route: "/",
      path: "/",
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Reminders" }),
    ).toBeVisible();
    expect(headBlocks()).toHaveLength(3);
    expect(headBlocks().at(-1)?.textContent).toBe("Synthetic demo data");
    letGo();
    expect(await screen.findByText("1 record")).toBeInTheDocument();
    expect(screen.getByText("1 sample")).toBeVisible();
    expect(headBlocks()).toEqual([]);
  });

  it.each([
    [
      "the samples are",
      "reminders",
      "Confirm payment for SO-20261102-0005 is overdue",
    ],
    [
      "what was sent is",
      "reminders/for-me",
      "The air waybill for SO-0008 is still missing.",
    ],
  ])(
    "keeps that place while %s still on the way",
    async (_what, late, inAlready) => {
      server.use(
        sentToMe({ stored: [NOTICE] }),
        getWorkflowsMyRemindersMockHandler(reminders),
      );
      const letGo = holdBack(`*/api/v1/workflows/${late}`);
      renderWorkflowPage(<RemindersPage />, {
        role: "LOGISTICS",
        route: "/",
        path: "/",
      });
      expect(await screen.findByText(inAlready)).toBeVisible();
      expect(headBlocks()).toHaveLength(3);
      letGo();
      expect(await screen.findByText("1 record")).toBeInTheDocument();
      expect(headBlocks()).toEqual([]);
    },
  );

  it("asks for the most of each list, so that a long one is not cut at the usual page", async () => {
    const asked = new Map<string, string | null>();
    server.use(
      sentToMe({ stored: [NOTICE], sample: [SAMPLE_NOTICE] }),
      getWorkflowsMyRemindersMockHandler(reminders),
    );
    server.use(
      // The newest is asked first. It answers nothing, so the others are asked next.
      http.get("*/api/v1/workflows/*", ({ request }) => {
        const { pathname, searchParams } = new URL(request.url);
        const list = pathname.split("/workflows/")[1] ?? "";
        asked.set(
          `${list} ${searchParams.get("source") ?? "both"}`,
          searchParams.get("pageSize"),
        );
      }),
    );
    renderWorkflowPage(<RemindersPage />, {
      role: "LOGISTICS",
      route: "/",
      path: "/",
    });
    await screen.findByText("1 about a sample");
    await waitFor(() => {
      expect(Object.fromEntries(asked)).toEqual({
        "reminders sample": "100",
        "reminders/for-me stored": "200",
        "reminders/for-me sample": "200",
      });
    });
  });

  // A list it may not read would come back refused, and stand in the audit trail.
  it.each([
    ["one that may open any opens Support's", "MANAGEMENT", ["SUPPORT"]],
    ["one that may open none opens none", "SYSTEM_ADMIN", []],
  ] as const)(
    "asks for no list of its own for a role without an inbox: %s",
    async (_what, role, opened) => {
      const own: string[] = [];
      const others: string[] = [];
      server.use(
        sentToMe({ stored: [NOTICE] }),
        getWorkflowsMyRemindersMockHandler(({ request }) => {
          own.push(request.url);
          return none;
        }),
        getWorkflowsInboxRemindersMockHandler(({ params }) => {
          others.push(params.role);
          return none;
        }),
      );
      renderWorkflowPage(<RemindersPage />, {
        role,
        route: "/",
        path: "/",
        extraPermissions: ["workflows.read"],
      });
      expect(await screen.findByText("1 record")).toBeInTheDocument();
      expect(own).toEqual([]);
      expect(others).toEqual(opened);
    },
  );

  it("shows what is due, its stage and where it was passed up to", async () => {
    server.use(getWorkflowsMyRemindersMockHandler(reminders));
    const { container } = renderWorkflowPage(<RemindersPage />, {
      role: "LOGISTICS",
      route: "/",
      path: "/",
    });
    expect(
      await screen.findByText("The air waybill for SO-0008 is still missing."),
    ).toBeInTheDocument();
    expect(screen.getByText("Escalated")).toBeInTheDocument();
    expect(
      screen.getByText("Passed up to Management approver"),
    ).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens the SPR a reminder is about", async () => {
    const [first] = reminders.data;
    if (!first) throw new Error("no reminder");
    server.use(
      getWorkflowsMyRemindersMockHandler({
        ...reminders,
        data: [
          {
            ...first,
            kind: "TASK_DUE",
            stage: "sent",
            orderNo: "SO-0078",
            message: "Approve or reject the SPR for SO-0078.",
            toRole: "APPROVER",
            escalatedTo: null,
            ref: { recordNo: "SPR-20261109-0003", navisionNo: null },
            spr: {
              itemNo: "I-0292",
              itemDescription: "Vertiv Rack Rail Kit",
              quantity: "90",
              monthsOfCover: "0.4",
            },
          },
        ],
      }),
    );
    renderWorkflowPage(<RemindersPage />, {
      role: "APPROVER",
      route: "/",
      path: "/",
    });
    expect(
      await screen.findByRole("link", { name: "SPR-20261109-0003" }),
    ).toHaveAttribute("href", "/workflows/sprs/SPR-20261109-0003");
    // What it would buy, as the task row says it.
    expect(screen.getByText("90 × Vertiv Rack Rail Kit")).toBeInTheDocument();
    expect(screen.getByText("Under a month of stock")).toBeInTheDocument();
    // The message says it is a due task, so the kind is not repeated.
    expect(screen.queryByText("Task due")).toBeNull();
  });

  it("has an empty state, and no part for samples when there are none", async () => {
    server.use(getWorkflowsMyRemindersMockHandler(none));
    renderWorkflowPage(<RemindersPage />, {
      role: "LOGISTICS",
      route: "/",
      path: "/",
    });
    expect(await screen.findByText("0 records")).toBeInTheDocument();
    expect(screen.getByText("No reminders")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Reminders appear here when a task is close to its due date.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("region", { name: "Samples" })).toBeNull();
  });

  // The picker is an extra choice: it must not move a role with a list of its own off it.
  it("opens its own samples first for a role that holds an inbox and may read any, and says so when another role has none", async () => {
    const asked: string[] = [];
    server.use(
      sentToMe({ stored: [NOTICE] }),
      getWorkflowsMyRemindersMockHandler(reminders),
      getWorkflowsInboxRemindersMockHandler(({ params }) => {
        asked.push(params.role);
        return none;
      }),
    );
    renderWorkflowPage(<RemindersPage />, {
      role: "APPROVER",
      route: "/",
      path: "/",
      extraPermissions: ["workflows.inboxes.any"],
    });
    expect(
      await screen.findByText("The air waybill for SO-0008 is still missing."),
    ).toBeInTheDocument();
    expect(asked).toEqual([]);
    const group = screen.getByRole("group", { name: "Show the inbox of" });
    fireEvent.click(within(group).getByRole("button", { name: "Logistics" }));
    const samples = screen.getByRole("region", { name: "Samples" });
    expect(await within(samples).findByText("No reminders")).toBeVisible();
    expect(asked).toEqual(["LOGISTICS"]);
    // What went out to the person is theirs, whichever inbox they look at.
    expect(
      within(screen.getByRole("region", { name: "Sent to you" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(1);
  });

  it("says so when the samples cannot be loaded", async () => {
    server.use(
      http.get("*/api/v1/workflows/reminders", () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-samples-1"), {
          status: 500,
        }),
      ),
    );
    renderWorkflowPage(<RemindersPage />, {
      role: "LOGISTICS",
      route: "/",
      path: "/",
    });
    const samples = await screen.findByRole("region", { name: "Samples" });
    expect(await within(samples).findByRole("alert")).toHaveTextContent(
      "trace-samples-1",
    );
  });
});

describe("what has been sent to you", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["workflows", "directions-home"]);
  });

  beforeEach(() => {
    const empty = getWorkflowsMyRemindersResponseMock({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0, samples: 0, mock: true },
    });
    server.use(
      getWorkflowsMyRemindersMockHandler(empty),
      getWorkflowsInboxRemindersMockHandler(empty),
    );
  });

  const open = (role: "APPROVER" | "MANAGEMENT" = "APPROVER") =>
    renderWorkflowPage(<RemindersPage />, { role, route: "/", path: "/" });

  it("shows a sent notice with its kind, its dates and a link to the order", async () => {
    server.use(sentToMe({ stored: [NOTICE] }));
    const { container } = open();
    const sent = await screen.findByRole("region", { name: "Sent to you" });
    const kind = await within(sent).findByText("Escalation");
    expect(kind.closest("[data-tone]")).toHaveAttribute("data-tone", "danger");
    expect(
      within(sent).getByText("Confirm payment for SO-20261102-0005 is overdue"),
    ).toBeInTheDocument();
    expect(within(sent).getByText("Due 2 Nov 2026")).toBeVisible();
    expect(within(sent).getByText(/^Sent 2 Nov 2026, 1:00\spm$/)).toBeVisible();
    expect(
      within(sent).getByText(
        "Reminders and escalations on tasks still open. They clear when the task is done.",
      ),
    ).toBeVisible();
    expect(
      within(sent).getByRole("link", { name: "SO-20261102-0005" }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0005");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("names an SPR raised from stock by its own number, and links to the SPR", async () => {
    server.use(sentToMe({ stored: [SPR_NOTICE] }));
    open();
    const sent = await screen.findByRole("region", { name: "Sent to you" });
    expect(
      await within(sent).findByText(
        "Hand SPR back for SPR-20270104-0007 is overdue",
      ),
    ).toBeVisible();
    expect(
      within(sent).getByRole("link", { name: "SPR-20270104-0007" }),
    ).toHaveAttribute("href", "/workflows/sprs/SPR-20270104-0007");
  });

  it.each([
    ["APPROVER", "Management approver"],
    ["MANAGEMENT", "Support"],
  ] as const)(
    "stands above everything else for %s, whose picker starts on %s",
    async (role, picked) => {
      server.use(sentToMe({ stored: [NOTICE] }));
      open(role);
      const samples = await screen.findByRole("region", { name: "Samples" });
      const sent = screen.getByRole("region", { name: "Sent to you" });
      const picker = screen.getByRole("group", { name: "Show the inbox of" });
      expect(
        within(picker).getByRole("button", { pressed: true }),
      ).toHaveTextContent(picked);
      for (const below of [picker, samples]) {
        expect(
          sent.compareDocumentPosition(below) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
    },
  );

  it("names what went out about samples apart, never counts it, and keeps it closed until somebody asks (#755)", async () => {
    server.use(sentToMe({ sample: [SAMPLE_NOTICE] }));
    const { container } = open();
    const fold = await screen.findByText("1 about a sample");
    const sent = screen.getByRole("region", { name: "Sent to you" });
    expect(within(sent).getByText("No reminders")).toBeInTheDocument();
    expect(screen.getByText("0 records")).toBeInTheDocument();
    expect(fold.closest("details")).not.toHaveAttribute("open");
    await userEvent.click(fold);
    expect(
      await within(sent).findByText("Approve SPR for SO-0005 is overdue"),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says nothing of samples when none went out about them", async () => {
    server.use(sentToMe({ stored: [NOTICE] }));
    open();
    expect(await screen.findByText("1 record")).toBeInTheDocument();
    expect(screen.queryByText(/about a? ?sample/)).toBeNull();
  });

  it("says so when they cannot be loaded, because one may be waiting", async () => {
    server.use(
      http.get("*/api/v1/workflows/reminders/for-me", () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-notices-1"), {
          status: 500,
        }),
      ),
    );
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "trace-notices-1",
    );
    expect(screen.queryByText("0 records")).toBeNull();
  });
});
