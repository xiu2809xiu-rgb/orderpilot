import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { PanelEntryRow } from "@/app/shell/PanelEntryRow";
import i18n from "@/i18n";
import { getExceptionsListMockHandler } from "@/lib/api/generated/endpoints/exceptions/exceptions.msw";
import type { ExceptionsList200 } from "@/lib/api/generated/model";
import { axeViolations } from "@/test/axe";
import { useSessionStore } from "@/stores/session";
import { errorBody, sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import ExceptionsPage from "./ExceptionsPage";
import exceptions from "./index";

/** The queue as the server sends it. Every exception is a sample's unless a test says otherwise. */
const queue = (rows: object[], samples = rows.length) =>
  ({
    data: rows,
    meta: { page: 1, pageSize: 10, total: rows.length, samples, mock: true },
  }) as ExceptionsList200;

/** A value every role may see, as the server sends a quantity or a date (#291). */
const shown = (name: string, value: string) => ({
  field: `exception.${name}`,
  classification: "internal",
  masked: false,
  value,
  reason: null,
});

/** A price as the server sends it to a role that works with pricing. */
const shownPrice = (value: string) => ({
  field: "item.unitPrice",
  classification: "confidential",
  masked: false,
  value,
  reason: null,
});

/** A price as the server sends it to a role that does not: no figure at all. */
const HIDDEN_PRICE = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};

const mismatch = {
  id: "e1",
  orderNo: "SO-0007",
  customerNo: "C0007",
  customerName: "Harbour Marine Supply",
  ruleId: "mock.sample-quantity",
  ruleLabel: "Packing list quantity against the PO (sample result)",
  summary: "Item 1000: the packing list says 40, the PO says 50",
  expected: shown("expected", "50"),
  actual: shown("actual", "40"),
  difference: shown("difference", "-10"),
  tolerance: { label: "Quantity difference (units)", value: "0" },
  fixBy: "SUPPORT",
  state: "OPEN",
  openedAt: "2026-10-02T09:00:00.000Z",
};

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderPage(beside?: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        {beside}
        <ExceptionsPage />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the exceptions queue", () => {
  it("says what differs, by how much and who should fix it", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(getExceptionsListMockHandler(queue([mismatch])));
    const view = renderPage();
    expect(await screen.findByText("Item 1000")).toBeVisible();
    expect(screen.getByText("Item 1000").parentElement?.textContent).toContain(
      "Warns",
    );
    expect(screen.getByText("PL: 40 \u00b7 PO: 50")).toBeVisible();
    expect(screen.getByText("Warns")).toBeVisible();
    expect(screen.getByText("10 units fewer")).toBeVisible();
    expect(screen.getByText("PL vs PO")).toBeVisible();
    expect(screen.queryByText(/sample result/)).toBeNull();
    expect(screen.getByText("Support")).toBeVisible();
    expect(screen.getByText("Mock")).toBeVisible();
    expect(screen.getByRole("link", { name: "SO-0007" })).toHaveAttribute(
      "href",
      "/orders/SO-0007",
    );
    expect(
      screen.getByRole("columnheader", { name: /Order No\./ }),
    ).toBeVisible();
    expect(
      screen.getByRole("columnheader", { name: "Discrepancy" }),
    ).toBeVisible();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("counts the stored records' exceptions beside the title, and names the samples apart (#703)", async () => {
    await i18n.loadNamespaces(["exceptions", "common", "components"]);
    const real = { ...mismatch, id: "e9", orderNo: "SO-20261227-0001" };
    server.use(getExceptionsListMockHandler(queue([mismatch, real], 1)));
    renderPage();
    expect(await screen.findByText("1 sample")).toBeVisible();
    expect(screen.getByText("1 record")).toBeInTheDocument();
    // The queue itself still lists both.
    expect(screen.getByRole("link", { name: "SO-0007" })).toBeVisible();
    expect(
      screen.getByRole("link", { name: "SO-20261227-0001" }),
    ).toBeVisible();
  });

  it("shows the menu's number, and leaves it alone while other exceptions are listed (#703)", async () => {
    await i18n.loadNamespaces(["exceptions", "common", "components"]);
    const user = userEvent.setup();
    const entry = exceptions.menu.find((each) => each.count);
    if (!entry) throw new Error("exceptions has no menu entry with a count");
    server.use(
      http.get("*/api/v1/exceptions", ({ request }) => {
        const url = new URL(request.url);
        // The menu's own request is an old answer: the page's is the newer one.
        if (url.searchParams.get("source") === "stored") {
          return HttpResponse.json({
            data: [],
            meta: { page: 1, pageSize: 1, total: 9, samples: 1, mock: false },
          });
        }
        const open = url.searchParams.get("state") === "OPEN";
        const real = [1, 2].map((n) => ({
          ...mismatch,
          id: `r${String(n)}`,
          orderNo: `SO-20261227-000${String(n)}`,
        }));
        return HttpResponse.json(
          queue(open ? [mismatch, ...real] : [mismatch, ...real, ...real], 1),
        );
      }),
    );
    useSessionStore.getState().setSession(sessionFor("SUPPORT"));
    renderPage(<PanelEntryRow entry={entry} current collapsed={false} />);
    expect(
      await screen.findByRole("link", { name: /^Exceptions\s*2\s*waiting$/ }),
    ).toBeVisible();
    // Every state: more rows, and still the same work in the menu.
    await user.click(
      screen.getByRole("button", { name: "Clear filter: Open" }),
    );
    expect(await screen.findByText("4 records")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Exceptions\s*2\s*waiting$/ }),
    ).toBeVisible();
  });

  it("keeps singular/plural grammar clean on the variance pill", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    const oneUnitOff = {
      ...mismatch,
      id: "e2",
      summary: "Item 1001: the packing list says 19, the PO says 20",
      difference: shown("difference", "-1"),
    };
    server.use(getExceptionsListMockHandler(queue([oneUnitOff])));
    renderPage();
    expect(await screen.findByText("1 unit fewer")).toBeVisible();
    expect(screen.queryByText(/\bunits\b/)).toBeNull();
  });

  it("drops the redundant 'than the PO' from an already-worded variance", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    const worded = {
      ...mismatch,
      id: "e5",
      summary: "Item I-0202: the packing list says 138, the PO says 153",
      difference: shown("difference", "15 units fewer than the PO"),
    };
    server.use(getExceptionsListMockHandler(queue([worded])));
    renderPage();
    expect(await screen.findByText("15 units fewer")).toBeVisible();
    expect(screen.queryByText(/than the PO/)).toBeNull();
  });

  it("formats the shipping check as the bill of lading's due date", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    const awb = {
      ...mismatch,
      id: "e3",
      ruleId: "mock.sample-awb-due",
      ruleLabel: "Shipping document received on time (sample result)",
      summary: "The bill of lading was due on 2026-11-09 and has not arrived",
      expected: shown("expected", "2026-11-09"),
      actual: shown("actual", ""),
      difference: shown("difference", "2 days late"),
      tolerance: { label: "Shipping delay (days)", value: "0" },
    };
    server.use(getExceptionsListMockHandler(queue([awb])));
    renderPage();
    expect(await screen.findByText("Bill of lading")).toBeVisible();
    expect(
      screen.getByText("Bill of lading").parentElement?.textContent,
    ).toContain("Blocks");
    expect(screen.getByText("Due 9 Nov 2026")).toBeVisible();
    expect(screen.getByText("Blocks")).toBeVisible();
    expect(screen.getByText("2 days late")).toBeVisible();
  });

  it("formats the price check as PI against PO, in dollars", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    const price = {
      ...mismatch,
      id: "e4",
      ruleId: "mock.sample-price",
      ruleLabel: "Unit price on the PI against the PO (sample result)",
      summary: "Item I-0221: the PI's unit price differs from the PO's",
      expected: shownPrice("90.78"),
      actual: shownPrice("92.28"),
      difference: shownPrice("+$1.50 / unit"),
      tolerance: { label: "Unit price difference (USD)", value: "0" },
    };
    server.use(getExceptionsListMockHandler(queue([price])));
    renderPage();
    expect(await screen.findByText("Item I-0221")).toBeVisible();
    expect(screen.getByText("PI: $92.28 \u00b7 PO: $90.78")).toBeVisible();
    expect(screen.getByText("+$1.50 / unit")).toBeVisible();
  });

  it("sorts the rows on screen by order number when its header is clicked", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    const first = { ...mismatch, id: "e6", orderNo: "SO-0009" };
    const second = { ...mismatch, id: "e7", orderNo: "SO-0002" };
    server.use(getExceptionsListMockHandler(queue([first, second])));
    renderPage();
    await screen.findByRole("link", { name: "SO-0009" });
    const orderOf = (link: HTMLElement) =>
      within(link.closest("tr") ?? link).queryByRole("link")?.textContent;
    const rowsBefore = screen.getAllByRole("row").slice(1);
    expect(rowsBefore.map((r) => orderOf(r))).toEqual(["SO-0009", "SO-0002"]);

    await userEvent.click(screen.getByRole("button", { name: "Order No." }));
    await waitFor(() => {
      const rowsAfter = screen.getAllByRole("row").slice(1);
      expect(rowsAfter.map((r) => orderOf(r))).toEqual(["SO-0002", "SO-0009"]);
    });
  });

  it("narrows the rows on screen to one check from the Check column's own filter", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    const quantity = { ...mismatch, id: "e8", orderNo: "SO-0009" };
    const price = {
      ...mismatch,
      id: "e9",
      orderNo: "SO-0010",
      ruleLabel: "Unit price on the PI against the PO (sample result)",
    };
    server.use(getExceptionsListMockHandler(queue([quantity, price])));
    renderPage();
    await screen.findByRole("link", { name: "SO-0009" });
    expect(screen.getByRole("link", { name: "SO-0010" })).toBeVisible();

    await userEvent.click(
      screen.getByRole("button", { name: "Filter by check" }),
    );
    await userEvent.click(
      await screen.findByRole("menuitemradio", { name: "PI vs PO" }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "SO-0009" })).toBeNull();
    });
    expect(screen.getByRole("link", { name: "SO-0010" })).toBeVisible();
  });

  it("opens the order when the row itself is clicked, away from its link", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(getExceptionsListMockHandler(queue([mismatch])));
    renderPage();
    await userEvent.click(await screen.findByText("10 units fewer"));
    // The tab logic loads on first use, so the move arrives a moment later.
    await waitFor(() => {
      expect(screen.getByTestId("where")).toHaveTextContent("/orders/SO-0007");
    });
  });

  it("shows the open exceptions by default, and every state once the chip is cleared", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    const asked: (string | null)[] = [];
    server.use(
      http.get("*/api/v1/exceptions", ({ request }) => {
        asked.push(new URL(request.url).searchParams.get("state"));
        return HttpResponse.json(queue([mismatch]));
      }),
    );
    renderPage();
    const clear = await screen.findByRole("button", {
      name: "Clear filter: Open",
    });
    expect(asked.at(-1)).toBe("OPEN");
    fireEvent.click(clear);
    await waitFor(() => {
      expect(asked.at(-1)).toBe("ALL");
    });
    expect(
      screen.queryByRole("button", { name: "Clear filter: Open" }),
    ).toBeNull();
  });

  it("keeps the keyboard order toolbar, then chip, then table", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(getExceptionsListMockHandler(queue([mismatch])));
    const user = userEvent.setup();
    renderPage();
    const chip = await screen.findByRole("button", {
      name: "Clear filter: Open",
    });
    const search = screen.getByRole("searchbox");
    const table = screen.getByRole("table");
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(search, chip)).toBe(true);
    expect(follows(chip, table)).toBe(true);
    // Tab from the search box reaches the chip before anything in the table.
    search.focus();
    for (
      let step = 0;
      step < 12 && document.activeElement !== chip;
      step += 1
    ) {
      await user.tab();
      expect(table.contains(document.activeElement)).toBe(false);
    }
    expect(chip).toHaveFocus();
  });

  it("shows an empty queue with a next step", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(getExceptionsListMockHandler(queue([])));
    renderPage();
    expect(await screen.findByText("No exceptions")).toBeVisible();
    expect(screen.getByRole("link", { name: "Open orders" })).toBeVisible();
  });

  it("shows the error with its trace id", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(
      http.get("*/api/v1/exceptions", () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-exc-1"), {
          status: 500,
        }),
      ),
    );
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("trace-exc-1")).toBeInTheDocument();
  });

  it("shows permission denied when the API refuses the role", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(
      http.get("*/api/v1/exceptions", () =>
        HttpResponse.json(errorBody("FORBIDDEN"), { status: 403 }),
      ),
    );
    renderPage();
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeVisible();
  });
});

describe("the exceptions queue's hidden values (#291)", () => {
  const hiddenPrice = {
    ...mismatch,
    id: "e10",
    orderNo: "SO-0069",
    ruleId: "mock.sample-price",
    ruleLabel: "Unit price on the PI against the PO (sample result)",
    summary: "Item I-0075: the PI's unit price differs from the PO's",
    expected: HIDDEN_PRICE,
    actual: HIDDEN_PRICE,
    difference: HIDDEN_PRICE,
    tolerance: {
      label: "Price difference in USD (sample value)",
      value: "0.00",
    },
  };
  const rowOf = (orderNo: string) => {
    const row = screen.getByRole("link", { name: orderNo }).closest("tr");
    if (!row) throw new Error(`no row for ${orderNo}`);
    return row;
  };

  // The column choice is kept in the browser, so a test that shows a hidden
  // column must not leave it shown for the next one.
  afterEach(() => {
    localStorage.clear();
  });

  it("draws a price check's figures as the mask for a role without prices, and still says what differs and why", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(getExceptionsListMockHandler(queue([hiddenPrice])));
    const user = userEvent.setup();
    const view = renderPage();
    expect(await screen.findByText("Item I-0075")).toBeVisible();
    expect(
      screen.getByText("the PI's unit price differs from the PO's"),
    ).toBeVisible();
    const row = within(rowOf("SO-0069"));
    expect(row.getByRole("img", { name: "Hidden" })).toBeVisible();
    // One lock for the row: the comparison says what differs in words.
    const locks = row.getAllByRole("button", { name: "Why is this hidden?" });
    expect(locks).toHaveLength(1);
    expect(rowOf("SO-0069").textContent).not.toMatch(
      /\$|PI:|PO:|null|undefined|NaN|\d+\.\d{2}/,
    );
    expect(await axeViolations(view.container)).toEqual([]);
    const [lock] = locks;
    if (!lock) throw new Error("no lock");
    await user.hover(lock);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Prices are hidden unless your role works with pricing.",
    );
  });

  it("draws the Expected and Found columns as the mask where the server hid them, and as values where it did not", async () => {
    await i18n.loadNamespaces(["exceptions", "common"]);
    server.use(getExceptionsListMockHandler(queue([hiddenPrice, mismatch])));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Item I-0075");
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(screen.getByRole("checkbox", { name: "Expected" }));
    await user.click(screen.getByRole("checkbox", { name: "Found" }));
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("columnheader", { name: "Expected" }),
    ).toBeVisible();
    const priced = within(rowOf("SO-0069"));
    // The variance, then the two columns.
    expect(priced.getAllByRole("img", { name: "Hidden" })).toHaveLength(3);
    const counted = within(rowOf("SO-0007"));
    expect(counted.queryByRole("img", { name: "Hidden" })).toBeNull();
    expect(counted.getByText("50")).toBeVisible();
    expect(counted.getByText("40")).toBeVisible();
  });
});
