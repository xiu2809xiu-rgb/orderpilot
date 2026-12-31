import { screen, waitFor, within } from "@testing-library/react";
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
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor, sessionWithout } from "@/test/fixtures";
import OrdersScreen from "./OrdersScreen";
import {
  loadNamespaces,
  nth,
  openFilters,
  pressFold,
  renderAt,
  showOrders,
  SPECS,
  stubApi,
} from "./ordersTestKit";

const open = (query = "") => renderAt(<OrdersScreen />, `/orders${query}`);

const SUPPORT = sessionFor("SUPPORT");
const WITHOUT_TASKS = sessionWithout("SUPPORT", "tasks.complete");

/** The table's rows, once the orders have arrived. */
async function bodyRows(): Promise<HTMLElement[]> {
  await screen.findAllByRole("link", { name: /^SO-\d+$/ });
  return within(nth(screen.getAllByRole("table"), 0))
    .getAllByRole("row")
    .slice(1);
}

beforeAll(loadNamespaces);

beforeEach(() => {
  useSessionStore.setState({ status: "active", session: SUPPORT });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the Orders workspace", () => {
  it("holds every order in one table with the columns of both old pages", async () => {
    stubApi();
    open();
    const rows = await bodyRows();
    expect(rows).toHaveLength(SPECS.length);
    const table = nth(screen.getAllByRole("table"), 0);
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((head) => head.textContent.trim());
    for (const name of [
      "Order",
      "PO number",
      "Customer",
      "Stage",
      "Value",
      "Alerts",
    ]) {
      expect(heads).toContain(name);
    }
    // The age is a line of the stage cell now; its own column is under Columns.
    expect(heads).not.toContain("Order age");
    // Held at and the ship date fold under the number at every width
    // (orderFit.ts), so neither ever draws its own column header.
    expect(heads).not.toContain("Held at");
    expect(heads).not.toContain("Ship date");
    // The first order is the most overdue, as the tracker sorts them.
    expect(within(nth(rows, 0)).getByText("SO-0001")).toBeVisible();
    expect(within(nth(rows, 0)).getByText("3 d late")).toBeVisible();
    expect(
      within(nth(rows, 0)).getByRole("link", { name: "SO-0001" }),
    ).toHaveAttribute("href", "/orders/SO-0001");
  });

  it("leaves Held at and the ship date off the choice of columns, which could not turn on a column neither ever draws", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await bodyRows();
    await openFilters(user);
    await pressFold(user, "Columns");
    expect(screen.queryByRole("checkbox", { name: "Held at" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Ship date" })).toBeNull();
    // A column the window can actually draw is still there.
    expect(screen.getByRole("checkbox", { name: "Order age" })).toBeVisible();
  });

  it("draws the floating bulk-action bar after the table, so a tab walk reaches it last", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    const rows = await bodyRows();
    await user.click(
      within(nth(rows, 0)).getByRole("checkbox", { name: /^Select SO-/ }),
    );
    const table = nth(screen.getAllByRole("table"), 0);
    const bar = screen.getByText(/ticked$/).closest(".od-bulk-float");
    expect(bar).not.toBeNull();
    // It is fixed in place regardless, over the bottom of the page: this is
    // about where it sits in the DOM, for the keyboard, not on the screen.
    expect(
      table.compareDocumentPosition(bar as Node) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("puts the journey rail in each row, at the step the status belongs to", async () => {
    stubApi();
    open();
    const rows = await bodyRows();
    const rail = within(nth(rows, 0)).getByRole("list", {
      name: "Sales order journey",
    });
    const items = within(rail).getAllByRole("listitem");
    expect(items).toHaveLength(9);
    // Waiting for payment is the fourth step.
    expect(items[3]).toHaveAttribute("aria-current", "step");
    expect(items[2]).not.toHaveAttribute("aria-current");
  });

  it("counts the views under the filters and shows Needs me as the team's orders", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await bodyRows();
    const tabs = screen.getByRole("tablist", { name: "Views" });
    expect(within(tabs).getByRole("tab", { name: /^All\s*4$/ })).toBeVisible();
    expect(
      within(tabs).getByRole("tab", { name: /^Needs me\s*1$/ }),
    ).toBeVisible();
    expect(
      within(tabs).getByRole("tab", { name: /^Held up\s*2$/ }),
    ).toBeVisible();
    await user.click(within(tabs).getByRole("tab", { name: /^Needs me/ }));
    const rows = await waitFor(async () => {
      const found = await bodyRows();
      expect(found).toHaveLength(1);
      return found;
    });
    expect(within(nth(rows, 0)).getByText("SO-0002")).toBeVisible();
  });

  it("lays the same orders out as a board of the nine steps and a last column", async () => {
    stubApi();
    open("?view=stage");
    await screen.findByRole("button", { name: "SO-0001" });
    const board = screen.getByRole("region", { name: "Orders by stage" });
    const columns = within(board).getAllByRole("region");
    expect(columns).toHaveLength(10);
    const payment = within(board).getByRole("region", {
      name: "Payment received",
    });
    expect(within(payment).getByText("SO-0001")).toBeVisible();
    const done = within(board).getByRole("region", { name: "Done" });
    expect(within(done).getByText("SO-0004")).toBeVisible();
    // A card opens the side peek; the number is its button.
    expect(
      within(payment).getByRole("button", { name: "SO-0001" }),
    ).toBeVisible();
  });

  it("narrows by every filter of the old pages and says what is on", async () => {
    stubApi({ toConfirm: ["SO-0002"] });
    const user = userEvent.setup();
    open();
    await bodyRows();
    await openFilters(user);
    await user.click(screen.getByRole("button", { name: "Past due" }));
    await showOrders(user);
    expect(await bodyRows()).toHaveLength(1);
    const chips = screen.getByRole("list", { name: "Filters in force" });
    expect(within(chips).getByText("Past due")).toBeVisible();
    await user.click(
      within(chips).getByRole("button", { name: "Remove filter: Past due" }),
    );
    expect(await bodyRows()).toHaveLength(4);
    await openFilters(user);
    await user.click(screen.getByRole("button", { name: "Has exceptions" }));
    await showOrders(user);
    expect(within(nth(await bodyRows(), 0)).getByText("SO-0003")).toBeVisible();
    await openFilters(user);
    await user.click(screen.getByRole("button", { name: "Has exceptions" }));
    await user.click(screen.getByRole("button", { name: "Waiting on stock" }));
    await showOrders(user);
    expect(within(nth(await bodyRows(), 0)).getByText("SO-0004")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await bodyRows()).toHaveLength(4);
  });

  it("clears another filter already on when the past-due pill is clicked, so its count and the list agree", async () => {
    stubApi();
    const user = userEvent.setup();
    // Beta Stores' own order (SO-0002) is not the overdue one (SO-0001, Alpha
    // Traders): with this filter already on, a pill that only added its own
    // flag would say "1 past due" and then show none at all.
    open("?customer=C-0002");
    let rows = await bodyRows();
    expect(rows).toHaveLength(1);
    expect(within(nth(rows, 0)).getByText("SO-0002")).toBeVisible();

    await user.click(
      screen.getByRole("button", { name: "Show the 1 sample past due" }),
    );
    rows = await bodyRows();
    expect(rows).toHaveLength(1);
    expect(within(nth(rows, 0)).getByText("SO-0001")).toBeVisible();
    expect(
      screen.queryByRole("list", { name: "Filters in force" }),
    ).not.toHaveTextContent("Beta Stores");
  });

  it("counts the stored orders beside the title, under the filters in force, and names the samples apart (#703)", async () => {
    const draft = { ...nth(SPECS, 1), entered: "draft" as const };
    stubApi({
      specs: [
        ...SPECS,
        { ...draft, orderNo: "SO-20261102-0001" },
        { ...draft, orderNo: "SO-20261102-0002" },
      ],
    });
    const user = userEvent.setup();
    // Home's Open orders tile opens this address and shows the same two numbers.
    open("?open=true");
    expect(await bodyRows()).toHaveLength(5);
    const head = screen.getByRole("heading", {
      level: 1,
      name: "Orders",
    }).parentElement;
    expect(head).toHaveTextContent("2 records");
    expect(head).toHaveTextContent("3 samples");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await bodyRows()).toHaveLength(6);
    expect(head).toHaveTextContent("2 records");
    expect(head).toHaveTextContent("4 samples");
  });

  it("opens already filtered from the links the home screen and the tracker use", async () => {
    stubApi({ toConfirm: ["SO-0002"] });
    open("?step=pi&documentToConfirm=true");
    const rows = await bodyRows();
    expect(rows).toHaveLength(1);
    expect(within(nth(rows, 0)).getByText("SO-0002")).toBeVisible();
    expect(
      screen.getByRole("list", { name: "Filters in force" }),
    ).toHaveTextContent("Step: PI generated and sent");
  });

  it("hides prices from a role that may not see them, with the reason, and cannot sort by them", async () => {
    stubApi({ masked: true });
    open();
    await bodyRows();
    const body = document.body.textContent;
    expect(body).not.toContain("7,960.80");
    expect(body).not.toContain("7960.80");
    // The tracker also sends an amount; it is never the one shown.
    expect(screen.getAllByText("Hidden").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/prices are for roles that work with pricing/).length,
    ).toBeGreaterThan(0);
    const value = screen.getByRole("columnheader", { name: "Value" });
    expect(within(value).queryByRole("button")).toBeNull();
  });

  it("leaves Needs me out for a role with no tasks", async () => {
    useSessionStore.setState({ session: WITHOUT_TASKS });
    stubApi();
    open();
    await bodyRows();
    const tabs = screen.getByRole("tablist", { name: "Views" });
    expect(within(tabs).queryByRole("tab", { name: /Needs me/ })).toBeNull();
    expect(within(tabs).getAllByRole("tab")).toHaveLength(3);
  });

  it.each([
    ["a role with tasks", "mine", /^Needs me/, 1, SUPPORT],
    // An address from somebody with tasks: a view this role has no tab for would mark none.
    ["one with none", "mine", /^All/, 4, WITHOUT_TASKS],
    ["a role with tasks", "held", /^Held up/, 2, SUPPORT],
    ["one with none", "held", /^Held up/, 2, WITHOUT_TASKS],
  ] as const)(
    "marks the view of the address for %s with view=%s: %s",
    async (_, view, name, rows, session) => {
      useSessionStore.setState({ session });
      stubApi();
      open(`?view=${view}`);
      expect(await bodyRows()).toHaveLength(rows);
      const tabs = screen.getByRole("tablist", { name: "Views" });
      expect(
        within(tabs).getByRole("tab", { selected: true }),
      ).toHaveAccessibleName(name);
    },
  );

  it("offers New order as the one primary button and Upload a PO beside it", async () => {
    stubApi();
    open();
    await bodyRows();
    expect(screen.getByRole("link", { name: "New order" })).toHaveAttribute(
      "href",
      "/orders/new",
    );
    expect(screen.getByRole("link", { name: "Upload a PO" })).toHaveAttribute(
      "href",
      "/upload",
    );
  });

  it("opens the side panel with the order's steps, and goes through the list from it", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    const rows = await bodyRows();
    await user.click(within(nth(rows, 0)).getByText("Alpha Traders"));
    const peek = await screen.findByRole("dialog");
    expect(within(peek).getByText("SO-0001")).toBeVisible();
    expect(within(peek).getByText("1 of 4")).toBeVisible();
    expect(peek).toHaveAccessibleDescription("3 days late, waiting on Finance");
    expect(within(peek).getAllByRole("tab")).toHaveLength(9);
    expect(
      within(peek).getByRole("link", { name: /Open order/ }),
    ).toHaveAttribute("href", "/orders/SO-0001");
    await user.click(within(peek).getByRole("button", { name: "Next order" }));
    expect(await within(peek).findByText("2 of 4")).toBeVisible();
  });

  it("keeps an order open in the side panel when a refresh takes it out of the list, and says so there", async () => {
    stubApi();
    const user = userEvent.setup();
    const client = createQueryClient();
    renderAt(<OrdersScreen />, "/orders?overdue=true", client);
    const rows = await bodyRows();
    await user.click(within(nth(rows, 0)).getByText("Alpha Traders"));
    const peek = await screen.findByRole("dialog");
    expect(within(peek).getByText("1 of 1")).toBeVisible();
    // Somebody deals with it: it is not late any more, so this list has no orders.
    stubApi({
      specs: SPECS.map((spec) =>
        spec.orderNo === "SO-0001" ? { ...spec, daysOverdue: 0 } : spec,
      ),
    });
    await client.invalidateQueries();
    expect(await within(peek).findByText("Not in this list now")).toBeVisible();
    expect(peek).toHaveAccessibleName("SO-0001");
    expect(peek).toHaveAccessibleDescription("Waiting on Finance");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.getByText("No results match")).toBeVisible();
    // Its row is gone, so there is no menu to go back to.
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    });
  });

  it("gives focus back to the row's menu when the side peek closes", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await bodyRows();
    const menu = screen.getByRole("button", { name: "Actions for SO-0002" });
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Quick look" }),
    );
    expect(await screen.findByRole("dialog")).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    // Not the top of the page: the control that opened it.
    await waitFor(() => {
      expect(menu).toHaveFocus();
    });
  });

  it("gives focus to the menu of the order last shown, not of the one it was opened on", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?view=stage");
    const card = await screen.findByRole("button", { name: "SO-0001" });
    await user.click(card);
    const peek = await screen.findByRole("dialog");
    await user.click(within(peek).getByRole("button", { name: "Next order" }));
    expect(peek).toHaveAccessibleName("SO-0002");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "SO-0002" })).toHaveFocus();
    });
  });

  it("shows the error with its trace id and a way to retry", async () => {
    stubApi({ ordersFail: true });
    open();
    expect(await screen.findByText(/trace-123/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("says one thing when everything fails: no counts of nothing and no columns notice beside the error", async () => {
    stubApi({ ordersFail: true, trackerFail: true });
    open();
    expect(await screen.findByText(/trace-123/)).toBeVisible();
    // "All 0" would say there are no orders; the tabs show no number until the list has answered.
    const tabs = screen.getByRole("tablist", { name: "Views" });
    expect(within(tabs).getByRole("tab", { name: "All" })).toBeVisible();
    expect(tabs.textContent).not.toMatch(/\d/);
    expect(screen.queryByText("Some columns are not available")).toBeNull();
  });

  it("shows only the refusal to a role that may not read orders, with nothing to filter", async () => {
    stubApi({ ordersForbidden: true });
    open();
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 1, name: "Orders" }),
    ).toBeVisible();
    expect(screen.queryByRole("tablist", { name: "Views" })).toBeNull();
    expect(screen.queryByLabelText("Search")).toBeNull();
    expect(screen.queryByRole("link", { name: "New order" })).toBeNull();
  });

  it("has no accessibility violations", async () => {
    stubApi();
    const view = open("");
    await bodyRows();
    expect(await axeViolations(view.container)).toEqual([]);
  });
});
