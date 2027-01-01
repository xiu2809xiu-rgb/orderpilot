import type { Role, WorkflowTask } from "@orderpilot/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useToastStore } from "@/components/common/toast";
import { useSessionStore } from "@/stores/session";
import { sessionWithout } from "@/test/fixtures";
import { must } from "@/test/must";
import {
  leadSays,
  loadHomeNamespaces,
  makeTask,
  price,
  renderHome,
  serveHome,
} from "./homeTestKit";

/**
 * The button of a task that one click does says what it records, and the
 * message after it names who has the order next only where the state machine
 * always sends it to the same team. Each case is one kind of task, as the role
 * that holds it sees it.
 */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
  useToastStore.setState({ items: [] });
});

interface Case {
  role: Role;
  task: WorkflowTask;
  button: string;
  message: string;
  next: string | undefined;
  records: string;
}

const NOTHING = "Records that this is done. OrderPilot sends nothing.";
const CASES: Case[] = [
  {
    role: "PRODUCT_MANAGER",
    task: makeTask({
      kind: "RAISE_SPR",
      assigneeRole: "PRODUCT_MANAGER",
      orderNo: "SO-0082",
      ref: { recordNo: "SPR-20261115-0006", navisionNo: null },
    }),
    button: "Raise",
    message: "Raised the SPR for SO-0082",
    // No next team: a coordinator routes a raised SPR to the approver group
    // (ADR 0049, decision 3), and today it reaches nobody's list (#290).
    next: undefined,
    records: "Raises the SPR for approval. OrderPilot buys nothing.",
  },
  {
    role: "SUPPORT",
    task: makeTask({
      kind: "SEND_PI",
      assigneeRole: "SUPPORT",
      orderNo: "SO-0084",
    }),
    button: "Mark PI as sent",
    message: "Marked the PI for SO-0084 as sent",
    // No next team: waitingOnOf in order-state-machine.ts sends an order with no
    // prepayment due from AwaitingPayment straight to the warehouse, so Finance
    // is not always next.
    next: undefined,
    records: NOTHING,
  },
  {
    role: "WAREHOUSE",
    task: makeTask({ kind: "PACK_ORDER", orderNo: "SO-0088" }),
    button: "Mark as packed",
    message: "Marked SO-0088 as packed",
    // Packing always waits on Support's invoice (WAITING_ON in the machine).
    next: "Support makes the invoice and packing list next.",
    records: NOTHING,
  },
  {
    role: "WAREHOUSE",
    task: makeTask({ kind: "RECOUNT_CARTONS", orderNo: "SO-0090" }),
    button: "Mark as counted",
    message: "Marked the cartons for SO-0090 as counted",
    // A step the nine do not place keeps today's words: no claim about who is next.
    next: undefined,
    records: NOTHING,
  },
  {
    role: "LOGISTICS",
    task: makeTask({
      kind: "ADD_SHIPPING_DOCUMENTS",
      assigneeRole: "LOGISTICS",
      orderNo: "SO-0092",
    }),
    button: "Mark documents as added",
    message: "Marked the documents for SO-0092 as added",
    // SHIPPING_DOCUMENTS_RECEIVED always closes the order.
    next: "That was the order's last step.",
    records: NOTHING,
  },
];

describe.each(CASES)("the $task.kind task", (row) => {
  const { task } = row;
  const order = task.orderNo ?? "";

  it("says what it records, and describes what it does not do", async () => {
    serveHome({ tasks: [task] });
    renderHome(row.role);
    const button = await screen.findByRole("button", {
      name: `${row.button} for ${order}`,
    });
    expect(button).toHaveAccessibleDescription(row.records);
    // The focus helper finds the button by the first two, and tests by the last.
    expect(button).toHaveAttribute("data-task-action");
    expect(button).toHaveAttribute("data-task-id", task.id);
    expect(button).toHaveAttribute("data-order", order);
    expect(button.querySelector("svg")).not.toBeNull();
  });

  it("names the order, and the next team only where it is fixed, with Undo, and notes it in Done today", async () => {
    const user = userEvent.setup();
    const served = serveHome({ tasks: [task] });
    renderHome(row.role);
    await user.click(
      await screen.findByRole("button", {
        name: `${row.button} for ${order}`,
      }),
    );
    await waitFor(() => {
      expect(useToastStore.getState().items).toHaveLength(1);
    });
    const toast = useToastStore.getState().items[0];
    expect(toast?.message).toBe(row.message);
    expect(toast?.description).toBe(row.next);
    expect(toast?.undo).toBeTypeOf("function");
    expect(toast?.action).toEqual({
      label: "Open order",
      to: `/orders/${order}`,
    });
    expect(served.calls.some((call) => call.startsWith("POST "))).toBe(true);

    // The toast offers the order beside Undo, drawn by the shell's toaster.
    const open = await screen.findByRole("link", { name: "Open order" });
    expect(open).toHaveAttribute("href", `/orders/${order}`);
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();

    // Done today says what was done, for which order, and when; and opens the order.
    // The words are fixed text and only the time varies, so the pattern stays a
    // literal: the static scan refuses one built from a string.
    const lead = `${row.message} at `;
    const link = await screen.findByRole("link", {
      name: (name) =>
        name.startsWith(lead) && /^\d\d:\d\d$/.test(name.slice(lead.length)),
    });
    expect(link).toHaveAttribute("href", `/orders/${order}`);
  });
});

// A payment is never confirmed from Home: the amount, the bank reference and the
// date come from the bank advice, so the button opens the form that asks for them.
// It used to record the expected amount under a reference made up here.
describe("the payment task", () => {
  const payment = makeTask({
    kind: "CONFIRM_PAYMENT",
    assigneeRole: "FINANCE",
    orderNo: "SO-0086",
    expectedPayment: {
      paymentType: "prepayment",
      amount: price("100.00"),
      currencyCode: "USD",
    },
  });

  it("opens the form that asks for the amount, the reference and the date, and says so", async () => {
    serveHome({ tasks: [payment] });
    renderHome("FINANCE");
    const link = await screen.findByRole("link", {
      name: "Enter payment details for SO-0086",
    });
    expect(link).toHaveAttribute("href", "/workflows/orders/SO-0086");
    expect(link).toHaveAccessibleDescription(
      "Opens the form for the amount, the bank reference and the date.",
    );
    // The focus helper finds the button by this.
    expect(link).toHaveAttribute("data-task-action");
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
  });

  it("sends no request to confirm a payment, whatever is pressed", async () => {
    const user = userEvent.setup();
    const served = serveHome({ tasks: [payment] });
    renderHome("FINANCE");
    await user.click(
      await screen.findByRole("link", {
        name: "Enter payment details for SO-0086",
      }),
    );
    expect(served.calls.some((call) => call.startsWith("POST "))).toBe(false);
    expect(served.paid).toEqual([]);
  });
});

// The stock check is answered Yes or No on the order's steps page, where the
// lines and the stock available are, so the button goes straight there.
describe("the stock check", () => {
  const check = makeTask({
    kind: "CHECK_STOCK",
    assigneeRole: "PRODUCT_MANAGER",
    orderNo: "SO-0096",
  });

  it("opens the order's steps page, where the question is, and records nothing itself", async () => {
    const user = userEvent.setup();
    const served = serveHome({ tasks: [check] });
    renderHome("PRODUCT_MANAGER");
    const link = await screen.findByRole("link", {
      name: "Check stock for SO-0096",
    });
    expect(link).toHaveAttribute("href", "/workflows/orders/SO-0096");
    expect(link).toHaveAttribute("data-task-action");
    await user.click(link);
    expect(served.calls.some((call) => call.startsWith("POST "))).toBe(false);
  });
});

// A revised PO is asked for in a message, and sending that finishes the task
// (#228), so Home leads to the message.
describe("the request for a revised PO", () => {
  const request = makeTask({
    kind: "REQUEST_PO_REVISION",
    assigneeRole: "SUPPORT",
    orderNo: "SO-0094",
  });

  it("opens the message, says that it is read before it leaves, and records nothing itself", async () => {
    const user = userEvent.setup();
    const served = serveHome({ tasks: [request] });
    renderHome("SUPPORT");
    const link = await screen.findByRole("link", {
      name: "Ask for a revised PO for SO-0094",
    });
    expect(link).toHaveAttribute(
      "href",
      "/orders/SO-0094?tab=messages&ask=revised-po",
    );
    expect(link).toHaveAccessibleDescription(
      "Opens a message to the customer. You read it before you send it.",
    );
    expect(link).toHaveAttribute("data-task-action");
    expect(screen.queryByRole("button", { name: /Mark as asked/ })).toBeNull();
    await user.click(link);
    expect(served.calls.some((call) => call.startsWith("POST "))).toBe(false);
  });

  it("is only marked as asked by who may not write a message, and the order stays on hold", async () => {
    const user = userEvent.setup();
    serveHome({ tasks: [request] });
    renderHome("SUPPORT", {
      permissions: sessionWithout("SUPPORT", "drafts.edit").permissions,
    });
    const button = await screen.findByRole("button", {
      name: "Mark as asked for SO-0094",
    });
    expect(button).toHaveAccessibleDescription(NOTHING);
    expect(screen.queryByRole("link", { name: /revised PO/ })).toBeNull();
    await user.click(button);
    await waitFor(() => {
      expect(useToastStore.getState().items).toHaveLength(1);
    });
    const toast = useToastStore.getState().items[0];
    expect(toast?.message).toBe(
      "Marked the revised PO for SO-0094 as asked for",
    );
    // Marking it asked lifts nothing: the short-stock hold stays until the
    // revised PO is confirmed (#251, point 4).
    expect(toast?.description).toBe(
      "The order stays on hold until the customer sends a revised PO.",
    );
    expect(toast?.undo).toBeTypeOf("function");
  });
});

describe("the task that confirms the fields read from a PO", () => {
  const review = makeTask({
    kind: "REVIEW_FIELDS",
    assigneeRole: "SUPPORT",
    orderNo: "SO-0102",
  });

  // Only sample orders have this task, and their documents were never uploaded, so the button promises no review.
  it("only opens the order, and offers no review of the steps page", async () => {
    serveHome({ tasks: [review] });
    renderHome("SUPPORT");
    const link = await screen.findByRole("link", {
      name: "Open order for SO-0102",
    });
    expect(link).toHaveAttribute("href", "/orders/SO-0102");
    expect(link).toHaveTextContent("Open order");
    expect(screen.queryByRole("link", { name: /Review/ })).toBeNull();
    for (const anchor of screen.getAllByRole("link")) {
      expect(anchor.getAttribute("href")).not.toBe("/workflows/orders/SO-0102");
    }
  });
});

describe("the SPR task of the Product manager", () => {
  const raise = makeTask({
    kind: "RAISE_SPR",
    assigneeRole: "PRODUCT_MANAGER",
    orderNo: "SO-0083",
    ref: { recordNo: "SPR-20261115-0007", navisionNo: null },
    spr: {
      itemNo: "I-0100",
      itemDescription: "Samsung SSD 1 TB NVMe",
      quantity: "707.00",
      monthsOfCover: null,
    },
  });

  async function facts(): Promise<HTMLElement> {
    const lead = await screen.findByText(leadSays("Raise the SPR for SO-0083"));
    return must(lead.parentElement?.querySelector<HTMLElement>(".home-facts"));
  }

  it("says what must be done and for which order, with the SPR and what is short as facts", async () => {
    serveHome({ tasks: [raise] });
    renderHome("PRODUCT_MANAGER");
    const under = await facts();
    expect(
      within(under).getByText("707 short: Samsung SSD 1 TB NVMe"),
    ).toBeVisible();
    expect(
      within(under).getByRole("link", { name: "SPR-20261115-0007" }),
    ).toHaveAttribute("href", "/workflows/sprs/SPR-20261115-0007");
    // The sentence names the order, so its number is not said a second time.
    expect(under).not.toHaveTextContent("SO-0083");
    expect(
      within(under).getByRole("link", { name: "Open order" }),
    ).toHaveAttribute("href", "/orders/SO-0083");
    // The button carries an icon that is not the tick of "done".
    const button = screen.getByRole("button", { name: "Raise for SO-0083" });
    expect(button.querySelector("svg")?.getAttribute("class")).toContain(
      "clipboard-plus",
    );
  });

  it("tells an approver what is short, and leaves the SPR's number to the sentence and the button", async () => {
    serveHome({
      tasks: [{ ...raise, kind: "APPROVE_SPR", assigneeRole: "APPROVER" }],
    });
    renderHome("APPROVER");
    const lead = await screen.findByText(leadSays("Approve SPR-20261115-0007"));
    const under = must(
      lead.parentElement?.querySelector<HTMLElement>(".home-facts"),
    );
    expect(
      within(under).getByText("707 short: Samsung SSD 1 TB NVMe"),
    ).toBeVisible();
    expect(under).not.toHaveTextContent("SPR-20261115-0007");
  });

  it("says only what the task carries", async () => {
    serveHome({ tasks: [{ ...raise, spr: undefined }] });
    renderHome("PRODUCT_MANAGER");
    const under = await facts();
    expect(within(under).queryByText(/short:/)).toBeNull();
    expect(
      within(under).getByRole("link", { name: "SPR-20261115-0007" }),
    ).toBeVisible();
  });
});
