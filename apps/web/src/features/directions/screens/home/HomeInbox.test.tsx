import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useToastStore } from "@/components/common/toast";
import { useSessionStore } from "@/stores/session";
import { server } from "@/test/server";
import { HttpResponse, delay, http } from "msw";
import { axeViolations } from "@/test/axe";
import {
  HIDDEN_PRICE,
  loadHomeNamespaces,
  makeTask,
  price,
  renderHome,
  serveHome,
} from "./homeTestKit";

/**
 * What the old home protected for a role with an inbox, on the new home: the
 * loading, partial, empty, failed and refused states, the one-click action
 * with its Undo, where focus goes when a row leaves, the touch sizes, the
 * money on a payment shown whole, and the link to the whole inbox.
 */
// Warehouse receives its tasks with the prices masked (#275).
const PACK = makeTask({ orderNo: "SO-20261102-0100", amount: HIDDEN_PRICE });
const SECOND = makeTask({ orderNo: "SO-20261102-0101" });

// A sample order's task: work to look at, never work that waits.
const SAMPLE = makeTask({ orderNo: "SO-0004" });

function needs() {
  return screen.getByRole("region", { name: "Needs you" });
}

function tile(name: RegExp) {
  const tiles = screen.getByRole("region", { name: "Your numbers" });
  return within(tiles).getByRole("link", { name });
}

beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
  useToastStore.setState({ items: [] });
});

describe("the home page of a role with an inbox", () => {
  it("shows a skeleton for each tile and the task list while they load", async () => {
    server.use(
      http.get("*/api/v1/*", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderHome("WAREHOUSE");
    expect(
      await screen.findByRole("heading", { name: "Needs you" }),
    ).toBeVisible();
    // The list is announced once as loading, and the page has the shape of its rows.
    expect(within(needs()).getByRole("status")).toHaveTextContent("Loading");
    expect(
      await screen.findByRole("status", { name: "Loading Ready to pick" }),
    ).toBeInTheDocument();
  });

  it("keeps the page up when one tile fails, and offers a retry", async () => {
    serveHome({ tasks: [PACK], trackerStatus: 500 });
    renderHome("WAREHOUSE");
    const retry = await screen.findByRole("button", {
      name: "Could not load Ready to pick. Retry",
    });
    expect(retry).toBeVisible();
    await waitFor(() => {
      expect(tile(/My tasks/)).toHaveTextContent("1");
    });
    expect(await within(needs()).findByText("Pack the order")).toBeVisible();
  });

  it("says nothing needs the person, and shows a count of zero as 0", async () => {
    serveHome({ tasks: [] });
    renderHome("WAREHOUSE");
    expect(
      await screen.findByText("Nothing needs you right now"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(tile(/My tasks/)).toHaveTextContent("0");
    });
  });

  it("does the task in one click: the row leaves, the count drops and Undo is offered", async () => {
    const served = serveHome({ tasks: [PACK] });
    const { container } = renderHome("WAREHOUSE");
    const action = await screen.findByRole("button", {
      name: "Mark as packed for SO-20261102-0100",
    });
    await waitFor(() => {
      expect(tile(/My tasks/)).toHaveTextContent("1");
    });
    // Warehouse works with no prices: the row shows no figure, only the mask.
    expect(screen.queryByText(/USD 12,340/)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    fireEvent.click(action);
    await waitFor(() => {
      expect(served.done).toEqual([PACK.id]);
    });
    expect(
      await screen.findByText("Nothing needs you right now"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(tile(/My tasks/)).toHaveTextContent("0");
    });
    const toast = useToastStore.getState().items.at(-1);
    expect(toast?.message).toBe("Marked SO-20261102-0100 as packed");
    expect(toast?.description).toBe(
      "Support makes the invoice and packing list next.",
    );
    expect(toast?.undo).toBeTypeOf("function");
  });

  it("brings the row back on Undo, and puts focus on its action", async () => {
    const user = userEvent.setup();
    const served = serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE");
    await user.click(
      await screen.findByRole("button", {
        name: "Mark as packed for SO-20261102-0100",
      }),
    );
    await screen.findByText("Nothing needs you right now");
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(served.calls).toContain(`POST undo ${PACK.id}`);
    });
    const back = await screen.findByRole("button", {
      name: "Mark as packed for SO-20261102-0100",
    });
    await waitFor(() => {
      expect(back).toHaveFocus();
    });
  });

  it("moves focus to the next row's action when a row leaves", async () => {
    const user = userEvent.setup();
    serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    await user.click(
      await screen.findByRole("button", {
        name: "Mark as packed for SO-20261102-0100",
      }),
    );
    // Found again inside the wait: the refetch can draw the row anew, so the
    // button found before it is not always the one that ends up focused.
    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "Mark as packed for SO-20261102-0101",
        }),
      ).toHaveFocus();
    });
  });

  it("puts focus on the section's heading when the last row leaves", async () => {
    const user = userEvent.setup();
    serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE");
    await user.click(
      await screen.findByRole("button", {
        name: "Mark as packed for SO-20261102-0100",
      }),
    );
    await screen.findByText("Nothing needs you right now");
    await waitFor(() => {
      expect(
        within(needs()).getByRole("heading", { name: "Needs you" }),
      ).toHaveFocus();
    });
  });

  it("gives a touch screen 44 px targets on the action and the order link", async () => {
    serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE");
    const action = await screen.findByRole("button", {
      name: "Mark as packed for SO-20261102-0100",
    });
    expect(action.className).toContain("pointer-coarse:min-h-11");
    expect(
      screen.getByRole("link", { name: "SO-20261102-0100" }).className,
    ).toContain("pointer-coarse:min-h-11");
  });

  // The approver decides on the stock, the cover and the amount, and says why,
  // so an SPR is never approved from a list row.
  it("opens an SPR on its own page instead of approving it in one click", async () => {
    const approval = makeTask({
      kind: "APPROVE_SPR",
      assigneeRole: "APPROVER",
      orderNo: "SO-20261102-0200",
      ref: { recordNo: "SPR-20261102-0001", navisionNo: null },
    });
    const served = serveHome({ tasks: [approval] });
    renderHome("APPROVER");
    expect(
      await screen.findByRole("link", { name: "Approve SPR-20261102-0001" }),
    ).toHaveAttribute("href", "/workflows/sprs/SPR-20261102-0001");
    const review = await screen.findByRole("link", {
      name: "Review for SO-20261102-0200",
    });
    expect(review).toHaveAttribute("href", "/workflows/sprs/SPR-20261102-0001");
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
    expect(served.calls.some((call) => call.includes("approve"))).toBe(false);
  });

  it("opens the order for a task the person decides there, instead of a button that would guess", async () => {
    const approval = makeTask({
      kind: "APPROVE_SPR",
      assigneeRole: "APPROVER",
      orderNo: "SO-20261102-0201",
      ref: null,
    });
    serveHome({ tasks: [approval] });
    renderHome("APPROVER");
    expect(
      await screen.findByRole("link", { name: "Review for SO-20261102-0201" }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0201");
  });

  // The money a person confirms must be there whole, in the row, and never
  // behind a sideways scroll or cut off at the edge of a card.
  it("shows a payment's part and its whole in the row, and opens its form instead of confirming", async () => {
    const user = userEvent.setup();
    const payment = makeTask({
      kind: "CONFIRM_PAYMENT",
      assigneeRole: "FINANCE",
      orderNo: "SO-20261102-0300",
      amount: price("10607.54"),
      expectedPayment: {
        paymentType: "prepayment",
        amount: price("5303.77"),
        currencyCode: "USD",
      },
    });
    const served = serveHome({ tasks: [payment] });
    renderHome("FINANCE");
    const row = (
      await within(needs()).findByText("Confirm the payment")
    ).closest("[role='listitem']");
    if (!(row instanceof HTMLElement)) throw new Error("No row");
    await waitFor(() => {
      expect(row).toHaveTextContent("Due USD 5,303.77 of USD 10,607.54");
    });
    expect(within(needs()).queryByRole("table")).toBeNull();
    expect(needs().querySelector(".overflow-x-auto, [data-scroll]")).toBeNull();
    expect(
      within(row).getByRole("link", {
        name: "Enter payment details for SO-20261102-0300",
      }),
    ).toHaveAttribute("href", "/workflows/orders/SO-20261102-0300");
    await user.click(
      within(row).getByRole("link", {
        name: "Enter payment details for SO-20261102-0300",
      }),
    );
    expect(served.calls).not.toContain("POST payment SO-20261102-0300");
  });

  it("shows five rows, counts the rest and links to the whole inbox when there are more tasks than rows", async () => {
    const many = Array.from({ length: 11 }, (_, index) =>
      makeTask({ orderNo: `SO-20261102-0${String(500 + index)}` }),
    );
    serveHome({ tasks: many });
    renderHome("WAREHOUSE");
    expect(await screen.findByText("6 more waiting")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "View all tasks" }),
    ).toHaveAttribute("href", "/workflows");
    expect(within(needs()).getAllByRole("listitem")).toHaveLength(5);
  });

  it("puts a sample's task after the work, under its own heading, and never counts it (#703)", async () => {
    // The sample is due earlier, and still never stands above work.
    const late = { ...SAMPLE, dueAt: "2020-01-01T00:00:00.000Z" };
    serveHome({ tasks: [late, PACK] });
    const { container } = renderHome("WAREHOUSE");
    expect(
      await within(needs()).findByRole("heading", { name: "Samples" }),
    ).toBeVisible();
    const actions = within(needs()).getAllByRole("button", {
      name: /^Mark as packed for/,
    });
    expect(actions.map((action) => action.getAttribute("aria-label"))).toEqual([
      "Mark as packed for SO-20261102-0100",
      "Mark as packed for SO-0004",
    ]);
    await waitFor(() => {
      expect(tile(/^My tasks\s*1\s*,\s*1 sample$/)).toBeVisible();
    });
    const timeline = screen.getByRole("region", { name: "My timeline" });
    expect(
      within(timeline).getByText(
        "SO-0004 · Synthetic Harbour Traders · Sample",
      ),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says nothing waits while only samples are left, and still lists them (#703)", async () => {
    serveHome({ tasks: [SAMPLE] });
    renderHome("WAREHOUSE");
    expect(
      await within(needs()).findByText("Nothing needs you right now"),
    ).toBeVisible();
    expect(within(needs()).getAllByRole("listitem")).toHaveLength(1);
    await waitFor(() => {
      expect(tile(/^My tasks\s*0\s*,\s*1 sample$/)).toBeVisible();
    });
  });

  it("gives the five rows to the work, and says how many samples it leaves out (#703)", async () => {
    const work = Array.from({ length: 5 }, (_, index) =>
      makeTask({ orderNo: `SO-20261102-0${String(400 + index)}` }),
    );
    const samples = Array.from({ length: 3 }, (_, index) =>
      makeTask({ orderNo: `SO-000${String(5 + index)}` }),
    );
    serveHome({ tasks: [...samples, ...work] });
    renderHome("WAREHOUSE");
    expect(await screen.findByText("3 more samples")).toBeVisible();
    expect(within(needs()).getAllByRole("listitem")).toHaveLength(5);
    expect(within(needs()).queryByText(/SO-000/)).toBeNull();
    expect(screen.queryByText(/more waiting/)).toBeNull();
    expect(
      screen.getByRole("link", { name: "View all tasks" }),
    ).toHaveAttribute("href", "/workflows");
  });

  it("lists all five rows with no link to the inbox when exactly five wait", async () => {
    const five = Array.from({ length: 5 }, (_, index) =>
      makeTask({ orderNo: `SO-20261102-0${String(600 + index)}` }),
    );
    serveHome({ tasks: five });
    renderHome("WAREHOUSE");
    await screen.findAllByRole("button", { name: /^Mark as packed for/ });
    expect(within(needs()).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.queryByText(/more waiting/)).toBeNull();
    expect(screen.queryByRole("link", { name: /^View all/ })).toBeNull();
  });

  it("keeps focus on the next row when more tasks wait than rows", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 7 }, (_, index) =>
      makeTask({ orderNo: `SO-20261102-0${String(700 + index)}` }),
    );
    serveHome({ tasks: many });
    renderHome("WAREHOUSE");
    await user.click(
      await screen.findByRole("button", {
        name: "Mark as packed for SO-20261102-0702",
      }),
    );
    // A guard on the focus rule, not proof of the row count: focus lands on
    // the next row's action when more tasks wait than are shown.
    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "Mark as packed for SO-20261102-0703",
        }),
      ).toHaveFocus();
    });
  });

  it("has no link to the inbox when every task is already listed", async () => {
    serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    await screen.findAllByRole("button", { name: /^Mark as packed for/ });
    expect(screen.queryByRole("link", { name: /^View all/ })).toBeNull();
  });

  it("shows the error with its trace id and a retry when the tasks cannot load", async () => {
    const served = serveHome({ tasksStatus: 500 });
    renderHome("WAREHOUSE");
    const alert = await within(needs()).findByRole("alert");
    expect(alert).toHaveTextContent("trace-home-1");
    const before = served.calls.length;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(served.calls.length).toBeGreaterThan(before);
    });
    // The timeline does not say it a second time.
    expect(
      screen.getByText("Your timeline comes back when your tasks load."),
    ).toBeVisible();
    // The rest of the page stays up.
    expect(screen.getByRole("region", { name: "Your numbers" })).toBeVisible();
  });

  it("says the role may not read the tasks when the server refuses", async () => {
    serveHome({ tasksStatus: 403 });
    renderHome("WAREHOUSE");
    expect(
      await within(needs()).findByRole("heading", {
        name: "You do not have access to this",
      }),
    ).toBeVisible();
  });
});
