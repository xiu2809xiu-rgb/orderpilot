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
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import OrdersScreen from "../OrdersScreen";
import {
  loadNamespaces,
  LocationProbe,
  nth,
  openFilters,
  pressFold,
  renderAt,
  showOrders,
  SPECS,
  stubApi,
  stubWindow,
} from "../ordersTestKit";

// Everything that narrows the list but the search, and how it is laid out,
// stands behind one button. These tests use the panel on the whole screen, as
// a person does, because a choice in it has to reach the list and the address.

const open = (query = "") =>
  renderAt(
    <>
      <OrdersScreen />
      <LocationProbe />
    </>,
    `/orders${query}`,
  );

/** The filters, the search and the sort as the address holds them. */
const address = () =>
  Object.fromEntries(
    new URLSearchParams(screen.getByTestId("address").textContent),
  );

/** The order numbers in the table, once the orders have arrived. */
async function listed(): Promise<(string | null)[]> {
  const links = await screen.findAllByRole("link", { name: /^SO-[\w-]+$/ });
  return links.map((link) => link.textContent);
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const line = (words: string) =>
  within(screen.getByRole("dialog")).getByText(words);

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

describe("the Filters button", () => {
  it("is all that stands beside the search and More: no other filter or view control", async () => {
    stubApi();
    const view = open();
    await listed();
    const toolbar = view.container.querySelector<HTMLElement>(".od-toolbar");
    if (!toolbar) throw new Error("no toolbar");
    expect(within(toolbar).getByRole("searchbox")).toBeVisible();
    expect(
      within(toolbar)
        .getAllByRole("button")
        .map((one) => one.textContent.trim()),
    ).toEqual(["Filters", "More"]);
    expect(within(toolbar).queryByRole("combobox")).toBeNull();
    expect(screen.getAllByRole("tab")).toHaveLength(4);
  });

  it("opens every filter and view control in one panel, with the rarer ones folded away", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    const panel = await openFilters(user);
    const inside = within(panel);
    expect(
      inside.getByRole("region", { name: "Filters, sort and columns" }),
    ).toBeVisible();
    for (const chip of [
      "Past due",
      "Has exceptions",
      "Waiting on stock",
      "Has a document to confirm",
      "Open orders",
    ]) {
      expect(inside.getByRole("button", { name: chip })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    }
    for (const field of ["Stage and status", "Customer", "Sort by"]) {
      expect(inside.getByRole("combobox", { name: field })).toBeVisible();
    }
    expect(inside.getByLabelText("From")).toBeVisible();
    for (const words of ["More filters", "Columns", "Saved views"]) {
      expect(line(words)).toBeVisible();
      expect(line(words).closest("details")).not.toHaveAttribute("open");
    }
    // One filled button, which is the way back to the list.
    expect(
      [...panel.querySelectorAll("button[data-variant='default']")].map(
        (one) => one.textContent,
      ),
    ).toEqual(["Show 4 orders"]);
  });

  it("has no accessibility violations with everything in the panel open", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?sort=orderDate&overdue=true");
    await listed();
    await openFilters(user);
    for (const words of ["More filters", "Columns", "Saved views"]) {
      await pressFold(user, words);
    }
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("gets the keyboard back when the panel closes, by its own button or by Escape", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    await openFilters(user);
    await showOrders(user);
    await waitFor(() => {
      expect(button(/^Filters/)).toHaveFocus();
    });
    await openFilters(user);
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(button(/^Filters/)).toHaveFocus();
    });
  });
});

describe("the search beside it", () => {
  const field = () => screen.getByRole("searchbox", { name: "Search" });

  it("narrows the list to what is typed, and the address keeps it", async () => {
    stubApi();
    const user = userEvent.setup();
    const list = open();
    await listed();
    await user.type(field(), "Beta");
    await waitFor(() => {
      expect(address()).toEqual({ q: "Beta" });
    });
    expect(await listed()).toEqual(["SO-0002"]);
    list.unmount();
    open("?q=Beta");
    expect(await listed()).toEqual(["SO-0002"]);
    expect(field()).toHaveValue("Beta");
  });
});

describe("a filter chosen in the panel", () => {
  it("changes the list and the address at once, and the panel counts what is left", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    const panel = await openFilters(user);
    await user.click(button("Past due"));
    expect(address()).toEqual({ overdue: "true" });
    expect(button("Show 1 order")).toBeVisible();
    // The list is behind the panel, so the count is said in the panel too.
    expect(within(panel).getByText("Showing 1 order.")).toHaveAttribute(
      "role",
      "status",
    );
    await showOrders(user);
    expect(await listed()).toEqual(["SO-0001"]);
    expect(button("Filters 1 filter is on")).toBeVisible();
  });

  it("adds to the ones before it: both have to be true of an order", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    await openFilters(user);
    await user.click(button("Past due"));
    await user.click(button("Has exceptions"));
    expect(button("Show 0 orders")).toBeVisible();
    await user.click(button("Past due"));
    expect(button("Show 1 order")).toBeVisible();
    await showOrders(user);
    expect(await listed()).toEqual(["SO-0003"]);
  });

  it("can be a stage or one status of it, and the list says how many orders each stage holds", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    await openFilters(user);
    const field = () =>
      screen.getByRole("combobox", { name: "Stage and status" });
    expect(field()).toHaveTextContent("All stages (4)");
    await user.click(field());
    await user.click(
      await screen.findByRole("option", { name: "Waiting for payment" }),
    );
    expect(address()).toEqual({ status: "sample-awaiting-payment" });
    expect(field()).toHaveTextContent("Waiting for payment");
    await user.click(field());
    await user.click(
      await screen.findByRole("option", { name: "All of Processing" }),
    );
    expect(address()).toEqual({ stage: "processing" });
    expect(field()).toHaveTextContent("All of Processing");
    expect(button("Show 3 orders")).toBeVisible();
    await user.click(field());
    await user.click(
      await screen.findByRole("option", { name: /^All stages/ }),
    );
    expect(address()).toEqual({});
  });

  it("can be a customer, by name, and is asked for by number", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    await openFilters(user);
    const field = () => screen.getByRole("combobox", { name: "Customer" });
    await user.click(field());
    await user.click(
      await screen.findByRole("option", { name: /Alpha Traders/ }),
    );
    expect(address()).toEqual({ customer: "C-0001" });
    expect(field()).toHaveTextContent("Alpha Traders");
    expect(button("Show 2 orders")).toBeVisible();
    await user.click(field());
    await user.click(
      await screen.findByRole("option", { name: "All customers" }),
    );
    expect(address()).toEqual({});
  });

  it("can be how an order was entered and where it came from, and Any takes either off", async () => {
    stubApi({
      specs: [
        ...SPECS,
        { ...nth(SPECS, 1), orderNo: "SO-9001", entered: "draft" },
      ],
    });
    const user = userEvent.setup();
    open();
    await listed();
    await openFilters(user);
    await pressFold(user, "More filters");
    const choose = (group: string, name: string) =>
      user.click(
        within(screen.getByRole("group", { name: group })).getByRole("radio", {
          name,
        }),
      );
    await choose("Source", "Entered here");
    expect(address()).toEqual({ source: "stored" });
    expect(button("Show 1 order")).toBeVisible();
    await choose("Entry", "Draft");
    expect(address()).toEqual({ source: "stored", entry: "draft" });
    await choose("Source", "Any");
    expect(address()).toEqual({ entry: "draft" });
    expect(button("Show 1 order")).toBeVisible();
    await choose("Entry", "Any");
    expect(address()).toEqual({});
    // The arrow keys stay inside the choice they are in: from its first to its last.
    await user.keyboard("{ArrowUp}");
    expect(address()).toEqual({ entry: "void" });
    expect(screen.getByRole("radio", { name: "Void" })).toHaveFocus();
    expect(
      within(screen.getByRole("group", { name: "Entry" })).getByText("Entry"),
    ).not.toHaveClass("sr-only");
  });

  it("can be one status, which its own list says, so More filters stays folded", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?status=sample-awaiting-payment");
    await listed();
    await openFilters(user);
    expect(
      screen.getByRole("combobox", { name: "Stage and status" }),
    ).toHaveTextContent("Waiting for payment");
    expect(line("More filters").closest("details")).not.toHaveAttribute("open");
  });

  it("can be several statuses at once: their list says so, and More filters is open where they are", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?status=sample-awaiting-payment,sample-pi-to-send");
    expect(await listed()).toEqual(["SO-0001", "SO-0002"]);
    await openFilters(user);
    expect(
      screen.getByRole("combobox", { name: "Stage and status" }),
    ).toHaveTextContent("Several statuses");
    expect(line("More filters").closest("details")).toHaveAttribute("open");
    expect(button("Proforma invoice to send")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it.each([
    ["?entry=draft", "Entry", "Draft"],
    ["?source=sample", "Source", "Sample"],
  ])(
    "%s opens More filters by itself, where that filter is",
    async (query, group, choice) => {
      stubApi({
        specs: [
          ...SPECS,
          { ...nth(SPECS, 1), orderNo: "SO-9001", entered: "draft" },
        ],
      });
      const user = userEvent.setup();
      open(query);
      await listed();
      const panel = await openFilters(user);
      const radios = within(panel).getByRole("group", { name: group });
      expect(radios).toBeVisible();
      expect(within(radios).getByRole("radio", { name: choice })).toBeChecked();
    },
  );

  it("is taken off by Clear filters, which leaves the search, the view and the sort", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?view=held&q=SO&overdue=true&sort=shipmentDate&dir=asc");
    await listed();
    await openFilters(user);
    await user.click(button("Clear filters"));
    expect(address()).toEqual({
      view: "held",
      q: "SO",
      sort: "shipmentDate",
      dir: "asc",
    });
    // Nothing is left to clear: the button says so, and keeps the keyboard's place.
    expect(button("Clear filters")).toHaveAttribute("aria-disabled", "true");
    expect(button("Clear filters")).toHaveFocus();
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("has nothing to clear when none is on, and Clear filters then leaves the page where it is", async () => {
    stubApi({
      specs: Array.from({ length: 30 }, (_, at) => ({
        ...nth(SPECS, 1),
        orderNo: `SO-${String(9001 + at)}`,
      })),
    });
    const user = userEvent.setup();
    open("?page=2");
    expect(await listed()).toHaveLength(5);
    await openFilters(user);
    await user.click(button("Clear filters"));
    expect(address()).toEqual({ page: "2" });
  });
});

describe("the sort in the panel", () => {
  const field = () => screen.getByRole("combobox", { name: "Sort by" });
  const choose = async (
    user: ReturnType<typeof userEvent.setup>,
    name: string,
  ) => {
    await user.click(field());
    await user.click(await screen.findByRole("option", { name }));
  };

  it("sorts by a field no heading shows, says the two ways in that field's words, and goes back", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    expect(await listed()).toEqual([
      "SO-0001",
      "SO-0002",
      "SO-0003",
      "SO-0004",
    ]);
    await openFilters(user);
    expect(field()).toHaveTextContent("Most late first");
    expect(screen.queryByRole("group", { name: "Which way" })).toBeNull();
    await choose(user, "Ship date");
    expect(address()).toEqual({ sort: "shipmentDate", dir: "asc" });
    const ways = screen.getByRole("group", { name: "Which way" });
    // "Sort by" stands above them, so their own name is only heard.
    expect(within(ways).getByText("Which way")).toHaveClass("sr-only");
    // Two ways and no third: a sort goes one way or the other.
    expect(within(ways).getAllByRole("radio")).toHaveLength(2);
    expect(
      within(ways).getByRole("radio", { name: "Earliest first" }),
    ).toBeChecked();
    await user.click(within(ways).getByRole("radio", { name: "Latest first" }));
    expect(address()).toEqual({ sort: "shipmentDate", dir: "desc" });
    await showOrders(user);
    expect(await listed()).toEqual([
      "SO-0002",
      "SO-0001",
      "SO-0003",
      "SO-0004",
    ]);
    await openFilters(user);
    await choose(user, "Most late first");
    expect(address()).toEqual({});
    expect(screen.queryByRole("group", { name: "Which way" })).toBeNull();
  });

  it("starts a new field at its first way, whichever way the last one went", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?sort=orderDate&dir=desc");
    await listed();
    await openFilters(user);
    await choose(user, "Customer");
    expect(address()).toEqual({ sort: "customerName", dir: "asc" });
    expect(screen.getByRole("radio", { name: "A to Z" })).toBeChecked();
  });

  it("offers the value to a role that may see it", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    await openFilters(user);
    await choose(user, "Value");
    expect(address()).toEqual({ sort: "amount", dir: "asc" });
    await user.click(screen.getByRole("radio", { name: "Highest first" }));
    await showOrders(user);
    expect(await listed()).toEqual([
      "SO-0003",
      "SO-0002",
      "SO-0001",
      "SO-0004",
    ]);
  });

  it("does not offer the value to a role that may not see it", async () => {
    stubApi({ masked: true });
    const user = userEvent.setup();
    open("?sort=amount&dir=desc");
    await listed();
    await openFilters(user);
    // The address asks for it, and it is not in force: the figures would give themselves away.
    expect(field()).toHaveTextContent("Most late first");
    await user.click(field());
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Most late first",
      "Order",
      "Customer",
      "Order date",
      "Ship date",
      "Stage",
      "Entry",
    ]);
  });
});

describe("the columns and the saved views in the panel", () => {
  it("turn a column on for the list behind it", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    expect(
      screen.queryByRole("columnheader", { name: "Order age" }),
    ).toBeNull();
    await openFilters(user);
    await pressFold(user, "Columns");
    await user.click(screen.getByRole("checkbox", { name: "Order age" }));
    await showOrders(user);
    expect(
      screen.getByRole("columnheader", { name: "Order age" }),
    ).toBeVisible();
  });

  it("put a column in another place, and back in its own", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    const heads = () =>
      within(nth(screen.getAllByRole("table"), 0))
        .getAllByRole("columnheader")
        .map((head) => head.textContent.trim())
        .filter((name) => name === "Customer" || name === "Value");
    const usual = heads();
    expect(usual).toEqual(["Customer", "Value"]);
    await openFilters(user);
    await pressFold(user, "Columns");
    // The fold's line says it already.
    expect(
      screen.getByText("Show and order columns").classList.contains("sr-only"),
    ).toBe(true);
    while (!button("Move Value up").hasAttribute("aria-disabled")) {
      await user.click(button("Move Value up"));
    }
    await showOrders(user);
    expect(heads()).toEqual(["Value", "Customer"]);
    await openFilters(user);
    await pressFold(user, "Columns");
    await user.click(button("Reset columns"));
    await showOrders(user);
    expect(heads()).toEqual(usual);
  });

  it("save the columns with the filters, so a view looks as it did", async () => {
    stubApi();
    const user = userEvent.setup();
    open();
    await listed();
    await openFilters(user);
    await pressFold(user, "Columns");
    const age = () => screen.getByRole("checkbox", { name: "Order age" });
    await user.click(age());
    await pressFold(user, "Saved views");
    await user.type(screen.getByLabelText("Name for this view"), "With ages");
    await user.click(button("Save current view"));
    await user.click(button("Reset columns"));
    expect(age()).not.toBeChecked();
    await user.click(button("Apply With ages"));
    expect(age()).toBeChecked();
    // Kept in this browser, so the next test must not find either.
    await user.click(button("Delete With ages"));
    await user.click(button("Reset columns"));
  });

  it("save the filters under a name and put them back, with the panel still open to show them", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?overdue=true&sort=shipmentDate&dir=desc");
    await listed();
    await openFilters(user);
    await pressFold(user, "Saved views");
    await user.type(screen.getByLabelText("Name for this view"), "Late ones");
    await user.click(button("Save current view"));
    await user.click(button("Clear filters"));
    expect(button("Past due")).toHaveAttribute("aria-pressed", "false");
    await user.click(button("Apply Late ones"));
    expect(address()).toEqual({
      overdue: "true",
      sort: "shipmentDate",
      dir: "desc",
    });
    expect(button("Past due")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeVisible();
    // Kept in this browser, so the next test must not find it.
    await user.click(button("Delete Late ones"));
    expect(screen.getByText("No saved views yet.")).toBeVisible();
  });
});

describe("the panel before there is a list", () => {
  it("names no number when the orders did not load", async () => {
    stubApi({ ordersFail: true });
    const user = userEvent.setup();
    open();
    await screen.findByText(/trace-123/);
    const panel = await openFilters(user);
    expect(button("Show orders")).toBeVisible();
    expect(within(panel).getByRole("status")).toBeEmptyDOMElement();
    expect(
      screen.getByRole("combobox", { name: "Stage and status" }),
    ).toHaveTextContent(/^All stages$/);
  });
});

describe("a sort that no heading on screen can say", () => {
  const pills = () => screen.getByRole("list", { name: "Filters in force" });

  it("has a pill of its own, which is not a filter: not counted, and no Clear filters for it", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?sort=shipmentDate&dir=asc");
    await listed();
    expect(
      within(pills())
        .getAllByRole("button")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Remove sort: Ship date"]);
    expect(within(pills()).getByText("Sort: Ship date")).toBeVisible();
    expect(button("Filters")).toBeVisible();
    await user.click(button("Remove sort: Ship date"));
    expect(address()).toEqual({});
  });

  it("stays when Clear filters takes the filters off", async () => {
    stubApi();
    const user = userEvent.setup();
    open("?sort=shipmentDate&dir=asc&overdue=true");
    await listed();
    await user.click(button("Clear filters"));
    expect(address()).toEqual({ sort: "shipmentDate", dir: "asc" });
    expect(within(pills()).getByText("Sort: Ship date")).toBeVisible();
  });

  it("is there on a phone for every sort but the order's own, whose heading is the only one left", async () => {
    stubWindow(390, true);
    stubApi();
    const list = open("?sort=customerName&dir=asc");
    await listed();
    expect(within(pills()).getByText("Sort: Customer")).toBeVisible();
    list.unmount();
    open("?sort=orderNo&dir=asc");
    await listed();
    expect(screen.queryByRole("list", { name: "Filters in force" })).toBeNull();
  });

  it("has none for a column in view, whose heading says it, and has one on the board, which has no headings", async () => {
    stubApi();
    const list = open("?sort=customerName&dir=asc");
    await listed();
    expect(screen.queryByRole("list", { name: "Filters in force" })).toBeNull();
    list.unmount();
    open("?view=stage&sort=orderNo&dir=asc");
    await screen.findByRole("button", { name: "SO-0001" });
    expect(within(pills()).getByText("Sort: Order")).toBeVisible();
  });
});
