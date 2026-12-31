import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { todayInSingapore } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor, sessionWithout } from "@/test/fixtures";
import {
  loadNamespaces,
  nth,
  renderAt,
  SPECS,
  stubApi,
  taskOn,
} from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import { flowOf, step, stubFlow } from "./orderPageTestKit";

/** Opens an order as its route does: the number from the address, the tab from the query. */
const open = (orderNo: string, query = "") =>
  renderAt(<OrderPage orderNo={orderNo} />, `/orders/${orderNo}${query}`);

beforeAll(loadNamespaces);

beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** SO-0001 waits for payment: the fourth step. */
const PAID = "SO-0001";
/** SO-0003 has its papers checked: the sixth step. */
const CHECKED = "SO-0003";

/** An hour that is the same day in Singapore and in UTC, so whole days do not hang on when the test runs. */
const daysAgo = (days: number): string =>
  new Date(
    Date.parse(`${todayInSingapore()}T12:00:00.000Z`) - days * 86_400_000,
  ).toISOString();

describe("the order page", () => {
  it("heads the page with the number, the customer, its stage and its facts", async () => {
    stubApi();
    open(PAID);
    expect(
      await screen.findByRole("heading", { level: 1, name: "SO-0001" }),
    ).toBeVisible();
    // Inline with the title, vertically centred with "Sample", with no comma
    // and the customer's number styled as the Orders table styles it.
    expect(screen.getByText("Alpha Traders")).toBeVisible();
    expect(screen.getByText("C-0001")).toBeVisible();
    // The stage and the team that holds it are the status card's own facts.
    const status = screen.getByText("Current Stage").closest("dl");
    if (!status) throw new Error("no status facts");
    expect(within(status).getByText("Waiting for payment")).toBeVisible();
    expect(within(status).getByText("Finance")).toBeVisible();
    // The value, the PO and the dates are the facts bar below it.
    const facts = screen.getByText("PO number").closest("dl");
    if (!facts) throw new Error("no facts");
    expect(within(facts).getByText("PO-SO-0001")).toBeVisible();
    // The read-only order form showed the prepayment, and customers pay before shipping.
    expect(within(facts).getByText("30% prepayment")).toBeVisible();
    // Lateness is said once, by the badge under the title, not in either facts block.
    expect(within(status).queryByText("3 d late")).toBeNull();
    expect(within(facts).queryByText("3 d late")).toBeNull();
    expect(screen.getAllByText("3 d late")).toHaveLength(1);
  });

  it("explains Held at where it is a heading of the facts", async () => {
    stubApi();
    open(PAID);
    const facts = (await screen.findByText("Current Stage")).closest("dl");
    if (!facts) throw new Error("no facts");
    const term = within(facts).getByText("Held at");
    expect(term.tagName).toBe("ABBR");
    expect(term).toHaveAccessibleDescription(
      "The team that has the order now.",
    );
  });

  it("shows the journey with done, now and later, and who and when for done steps", async () => {
    stubApi();
    open(PAID);
    const rail = await screen.findByRole("list", {
      name: "Sales order journey",
    });
    const steps = within(rail).getAllByRole("listitem");
    expect(steps).toHaveLength(9);
    expect(steps[3]).toHaveAttribute("aria-current", "step");
    // Done: the actor and the day, from the order's own events.
    expect(within(nth(steps, 2)).getByText(/Support, /)).toBeVisible();
    // The badge under the title says how late the order is; the rail's current
    // step says "Now" and no more, so the page has one lateness figure.
    expect(within(nth(steps, 3)).getByText(/^Now:/)).toBeInTheDocument();
    expect(screen.queryByText(/Now, late/)).toBeNull();
    // The current step says how long it has waited and what is usual, in one short line.
    // The kit dates the sample's events at a fixed hour of a Singapore day (#336), so
    // the whole days waited are the same at any time the test runs.
    expect(
      within(nth(steps, 3)).getByText("Waiting 14d \u00b7 ~4d avg"),
    ).toBeVisible();
    // Later: a day the step is expected, worked from the usual times.
    expect(within(nth(steps, 4)).getByText(/^By /)).toBeVisible();
  });

  it("counts the wait from the workflow's record, not from the tracker's newest event", async () => {
    stubApi();
    // The workflow finished its last step six days ago; the tracker's own
    // current event is fourteen days old here, and on the sample data it is
    // always today, which is why the record's time is the one shown.
    stubFlow(() =>
      flowOf(PAID, {
        steps: [
          { ...step("pi-sent", "done"), completedAt: daysAgo(6) },
          step("payment-confirmed", "current"),
        ],
      }),
    );
    open(PAID);
    const rail = await screen.findByRole("list", {
      name: "Sales order journey",
    });
    const now = nth(within(rail).getAllByRole("listitem"), 3);
    expect(
      await within(now).findByText("Waiting 6d \u00b7 ~4d avg"),
    ).toBeVisible();
    expect(within(now).queryByText(/Waiting 14d/)).toBeNull();
  });

  it("does not begin the wait again when a customer on credit terms pays", async () => {
    stubApi();
    stubFlow(() =>
      flowOf(CHECKED, {
        prepaymentPercent: "0",
        steps: [
          {
            ...step("payment-confirmed", "done", "FINANCE"),
            completedAt: daysAgo(1),
          },
          { ...step("packed", "done", "WAREHOUSE"), completedAt: daysAgo(6) },
          step("invoiced", "current"),
        ],
      }),
    );
    open(CHECKED);
    const rail = await screen.findByRole("list", {
      name: "Sales order journey",
    });
    const now = nth(within(rail).getAllByRole("listitem"), 5);
    expect(await within(now).findByText(/^Waiting 6d/)).toBeVisible();
  });

  it("names the expected ship day as a compact estimate, with a tone pill beside it", async () => {
    stubApi();
    open(PAID);
    // The subtitle says the forecast's basis once, for every order.
    expect(
      await screen.findByText("Forecast based on similar orders"),
    ).toBeVisible();
    expect(screen.getByText(/^Est\. ship \w{3}, \d{1,2} \w{3}$/)).toBeVisible();
    // SO-0001 is overdue, so the journey card reads it as delayed.
    expect(screen.getByText("Delayed")).toBeVisible();
    // A step the data cannot time says so on the rail, where it is.
    const rail = screen.getByRole("list", { name: "Sales order journey" });
    expect(within(rail).getByText("No usual time")).toBeVisible();
  });

  it("fills the four tabs from the real data", async () => {
    stubApi();
    const user = userEvent.setup();
    open(PAID);
    await screen.findByRole("heading", { level: 1, name: "SO-0001" });
    const tabs = await screen.findByRole("tablist", { name: "Order details" });
    expect(
      within(tabs).getByRole("tab", { name: /^Lines\s*2$/ }),
    ).toHaveAttribute("aria-selected", "true");
    const lines = await screen.findByRole("table", {
      name: "Lines of the order",
    });
    expect(within(lines).getByText("Item 2")).toBeVisible();
    expect(within(lines).getByText("Short 5")).toBeVisible();
    expect(within(lines).getByText("Order total")).toBeVisible();

    await user.click(within(tabs).getByRole("tab", { name: /^Documents/ }));
    const customerPo = (await screen.findByText("Customer PO")).closest("li");
    if (!customerPo) throw new Error("no document row");
    expect(
      within(customerPo).getByText("A check found a difference"),
    ).toBeVisible();
    expect(screen.getByText("Packing list")).toBeVisible();

    await user.click(within(tabs).getByRole("tab", { name: /^Checks/ }));
    expect(await screen.findByText("Rule quantity")).toBeVisible();

    const activity = within(tabs).getByRole("tab", { name: /^Activity/ });
    expect(activity).toHaveTextContent(/^Activity[1-9]\d*$/);
    await user.click(activity);
    // Found by name: right after the click the Checks panel can still be the
    // visible one, and a slow runner would read it instead.
    const events = await screen.findByRole("tabpanel", { name: /^Activity/ });
    expect(await within(events).findByText("Payment received")).toBeVisible();
    expect(within(events).getByText("Current step")).toBeVisible();
  });

  it("says a document waits for a person when the tracker says so, without naming which", async () => {
    stubApi({ toConfirm: ["SO-0001"] });
    open(PAID, "?tab=documents");
    expect(
      await screen.findByText(
        "A document of this order waits for a person to confirm its fields",
      ),
    ).toBeVisible();
    expect(screen.getByText(/does not say which one/)).toBeVisible();
  });

  it("lists the documents the workflow knows, with the one waiting for a person marked", async () => {
    stubApi({ toConfirm: ["SO-0001"] });
    stubFlow(() =>
      flowOf("SO-0001", {
        documents: [
          {
            id: "d1",
            type: "CUSTOMER_PO",
            number: "PO-SO-0001",
            status: "confirmed",
            receivedAt: "2026-11-02T01:00:00.000Z",
            dueDate: null,
          },
          {
            id: "d2",
            type: "PACKING_LIST",
            number: "PL-77",
            status: "to-confirm",
            receivedAt: "2026-11-05T01:00:00.000Z",
            dueDate: null,
          },
          {
            id: "d3",
            type: "AWB",
            number: null,
            status: "expected",
            receivedAt: null,
            dueDate: "2026-11-23",
          },
        ],
      }),
    );
    open(PAID, "?tab=documents");
    // The workflow answers after the tracker: wait for its number.
    await screen.findByText("PL-77");
    const packing = screen.getByText("Packing list").closest("li");
    if (!packing) throw new Error("no document row");
    expect(within(packing).getByText("To confirm")).toBeVisible();
    expect(within(packing).getByText("PL-77")).toBeVisible();
    expect(within(packing).getByText("Received 5 Nov 2026")).toBeVisible();
    const awb = screen.getByText("Air waybill").closest("li");
    if (!awb) throw new Error("no AWB row");
    expect(within(awb).getByText("Expected by 23 Nov 2026")).toBeVisible();
    // The alert can name the document now, because the list does.
    expect(screen.getByText(/is marked To confirm/)).toBeVisible();
    expect(screen.queryByText(/does not say which one/)).toBeNull();
  });

  it("makes the person's own task the one primary button, finished here with one click", async () => {
    stubApi({ tasks: [taskOn("SO-0001", "SEND_PI")] });
    open(PAID);
    expect(
      await screen.findByRole("button", { name: "Mark PI as sent" }),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: /Mark PI as sent/ }),
    ).toHaveLength(1);
  });

  it("opens the order's own page of the app for a decision, and says when there is no task", async () => {
    stubApi({ tasks: [taskOn("SO-0001", "CONFIRM_PAYMENT")] });
    const view = open(PAID);
    expect(
      await screen.findByRole("link", { name: "Enter payment details" }),
    ).toHaveAttribute("href", "/workflows/orders/SO-0001");
    view.unmount();
    vi.unstubAllGlobals();
    stubApi();
    open(PAID);
    expect(
      await screen.findByText("You have no open task on this order."),
    ).toBeVisible();
  });

  it("opens the SPR itself for an SPR to decide, with its action in words", async () => {
    stubApi({
      tasks: [
        {
          ...taskOn("SO-0001", "APPROVE_SPR"),
          assigneeRole: "APPROVER",
          ref: { recordNo: "SPR-20261111-0003", navisionNo: null },
        },
      ],
    });
    open(PAID);
    expect(await screen.findByRole("link", { name: "Review" })).toHaveAttribute(
      "href",
      "/workflows/sprs/SPR-20261111-0003",
    );
    // A missing wording would show its key, as it did once.
    expect(screen.queryByText(/needs\.actions/)).toBeNull();
  });

  it("hides every price from a role that may not see them, with the reason", async () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("WAREHOUSE"),
    });
    stubApi({ masked: true });
    open(PAID);
    await screen.findByRole("heading", { level: 1, name: "SO-0001" });
    await screen.findByRole("table", { name: "Lines of the order" });
    const body = document.body.textContent;
    for (const hidden of ["7,960.80", "7960.80", "169.19", "553.93"]) {
      expect(body).not.toContain(hidden);
    }
    expect(
      screen.getAllByText(/prices are for roles that work with pricing/).length,
    ).toBeGreaterThan(2);
    // The reason is on the page in words too: a tablet has no hover to show it.
    expect(
      document.querySelector("[data-main] .od-fact-note")?.textContent,
    ).toBe("Hidden: prices are for roles that work with pricing");
  });

  it("keeps the facts and the lines for a role the tracker refuses, and says why there is no journey", async () => {
    stubApi({ trackerForbidden: true });
    open(PAID);
    expect(
      await screen.findByRole("heading", { level: 1, name: "SO-0001" }),
    ).toBeVisible();
    expect(
      screen.getByText(
        "The journey comes from the order tracker, which your role cannot read.",
      ),
    ).toBeVisible();
    expect(
      await screen.findByRole("table", { name: "Lines of the order" }),
    ).toBeVisible();
  });

  it("tells a role with no tasks nothing about one", async () => {
    useSessionStore.setState({
      status: "active",
      session: sessionWithout("SUPPORT", "tasks.complete"),
    });
    stubApi();
    open(PAID);
    await screen.findByRole("heading", { level: 1, name: "SO-0001" });
    expect(screen.queryByText(/no open task/)).toBeNull();
  });

  it.each([
    ["draft", /The steps start once this order is submitted/],
    ["void", /dropped before it was submitted, so it has no steps/],
  ] as const)(
    "does not ask the tracker or the workflow about a %s order, and still shows its facts and lines",
    async (entered, noSteps) => {
      const calls = stubApi({
        specs: [{ ...nth(SPECS, 1), orderNo: "SO-9001", entered }],
        flowDocuments: [],
      });
      open("SO-9001");
      expect(
        await screen.findByRole("heading", { level: 1, name: "SO-9001" }),
      ).toBeVisible();
      expect(
        await screen.findByRole("table", { name: "Lines of the order" }),
      ).toBeVisible();
      expect(screen.getByText(noSteps)).toBeVisible();
      // Each of those would answer 404 and leave an error in the console.
      expect(
        calls.filter((call) => call.includes("/tracker/orders/SO-")),
      ).toEqual([]);
      expect(
        calls.filter((call) => call.includes("/workflows/orders/")),
      ).toEqual([]);
    },
  );

  it("says plainly when the order is not found", async () => {
    stubApi();
    open("SO-9999");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "That order was not found",
      }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Back to Orders" })).toBeVisible();
    // A retry would ask the same question and get the same answer.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("shows the error with its trace id and a way to retry when the order cannot be read", async () => {
    stubApi({ orderFails: true });
    open(PAID);
    expect(await screen.findByText(/trace-order-500/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Orders" })).toBeVisible();
    expect(screen.queryByText("That order was not found")).toBeNull();
  });

  it("has no accessibility violations", async () => {
    stubApi({ tasks: [taskOn("SO-0001", "SEND_PI")] });
    const view = open(PAID, "?tab=checks");
    await screen.findByText("Rule quantity");
    expect(await axeViolations(view.container)).toEqual([]);
  });
});
