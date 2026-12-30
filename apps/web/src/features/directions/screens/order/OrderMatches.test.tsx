import type { OrderMatchRow, Role } from "@orderpilot/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axeViolations } from "@/test/axe";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { loadNamespaces, stubApi } from "../orders/ordersTestKit";
import { ChecksTab } from "./ChecksTab";
import { OrderMatches } from "./OrderMatches";
import { renderWithToasts } from "./orderPageTestKit";

const ORDER = "SO-0001";

const customerRow: OrderMatchRow = {
  kind: "customer",
  lineNo: null,
  printedNo: "C-0001",
  printedName: "Vellamar Network Stores",
  matchedNo: "C-0001",
  matchedName: "Vellamar Network Stores",
  possibleMatches: [
    { no: "C-0002", name: "Vellamar Network Stores Pte", basis: "name" },
  ],
};
const unmatchedItem: OrderMatchRow = {
  kind: "item",
  lineNo: 1,
  printedNo: "I-9999",
  printedName: "Mechanical keyboard",
  matchedNo: null,
  matchedName: null,
  possibleMatches: [
    { no: "I-0007", name: "Mechanical keyboard", basis: "description" },
    {
      no: "I-0008",
      name: "Mechanical keyboard, wireless",
      basis: "description",
    },
  ],
};
const plainItem: OrderMatchRow = {
  kind: "item",
  lineNo: 2,
  printedNo: "I-0003",
  printedName: "Optical mouse",
  matchedNo: "I-0003",
  matchedName: "Optical mouse",
  possibleMatches: [],
};

function draw(rows: OrderMatchRow[], options: { role?: Role } = {}) {
  useSessionStore.setState({
    status: "active",
    session: sessionFor(options.role ?? "SUPPORT"),
  });
  stubApi({ matches: { orderNo: ORDER, rows } });
  return renderWithToasts(<OrderMatches orderNo={ORDER} />, "/");
}

type Cells = [HTMLElement, HTMLElement, HTMLElement, HTMLElement];

/** The four cells of a row: kind, on the order, in Business Central, possible matches. */
function cellsOf(row: HTMLElement): Cells {
  const cells = within(row).getAllByRole("cell");
  const [a, b, c, d] = cells;
  if (!a || !b || !c || !d) throw new Error("a row has four cells");
  return [a, b, c, d];
}

async function rowOf(text: RegExp) {
  const rows = await screen.findAllByRole("row");
  const found = rows.find((row) => text.test(row.textContent));
  if (!found) throw new Error(`no row for ${String(text)}`);
  return found;
}

beforeAll(async () => {
  await loadNamespaces();
});
beforeEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("the matches section of the Checks tab", () => {
  it("shows the customer and each item with the number on the order and the record it matched", async () => {
    draw([customerRow, plainItem]);
    const region = await screen.findByRole("region", {
      name: "Customer and item matches",
    });
    expect(within(region).getAllByRole("columnheader")).toHaveLength(4);
    const customer = cellsOf(await rowOf(/Customer/));
    expect(customer[1]).toHaveTextContent("C-0001");
    expect(customer[2]).toHaveTextContent("C-0001");
    expect(customer[2]).toHaveTextContent("Vellamar Network Stores");
    const item = cellsOf(await rowOf(/Item 2/));
    expect(item[1]).toHaveTextContent("I-0003");
    expect(item[2]).toHaveTextContent("Optical mouse");
  });

  it("labels every possible match as possible and shows its own number", async () => {
    draw([customerRow, unmatchedItem]);
    const row = await rowOf(/Item 1/);
    const entries = within(cellsOf(row)[3]).getAllByRole("listitem");
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(within(entry).getByText("Possible")).toBeVisible();
    }
    expect(entries[0]).toHaveTextContent("I-0007");
    expect(entries[0]).toHaveTextContent("similar description");
    expect(entries[1]).toHaveTextContent("I-0008");
    expect(cellsOf(await rowOf(/Customer/))[3]).toHaveTextContent(
      "Possible C-0002 Vellamar Network Stores Pte similar name",
    );
  });

  it("never shows a look-alike in the matched column", async () => {
    draw([unmatchedItem]);
    const cells = cellsOf(await rowOf(/Item 1/));
    const matched = cells[2];
    expect(matched).toHaveTextContent("No record with this number");
    expect(matched).not.toHaveTextContent("I-0007");
    expect(matched).not.toHaveTextContent("I-0008");
    expect(matched).not.toHaveTextContent("Mechanical keyboard");
    expect(cells[3]).toHaveTextContent("I-0007");
    expect(cells[1]).toHaveTextContent("I-9999");
  });

  it("never shows the matched record among its own possibles", async () => {
    draw([
      {
        ...customerRow,
        possibleMatches: [
          { no: "C-0001", name: "Vellamar Network Stores", basis: "name" },
          { no: "C-0002", name: "Vellamar Network Stores Pte", basis: "name" },
        ],
      },
    ]);
    const cells = cellsOf(await rowOf(/Customer/));
    expect(cells[2]).toHaveTextContent("C-0001");
    const possible = cells[3];
    expect(possible).not.toHaveTextContent("C-0001");
    expect(within(possible).getAllByRole("listitem")).toHaveLength(1);
  });

  it('says "No record with this number" for a number that matched nothing and keeps its look-alikes', async () => {
    draw([unmatchedItem]);
    const cells = cellsOf(await rowOf(/Item 1/));
    expect(cells[2]).toHaveTextContent("No record with this number");
    expect(within(cells[3]).getAllByRole("listitem")).toHaveLength(2);
  });

  it("says None when a row has no possible match", async () => {
    draw([plainItem]);
    expect(cellsOf(await rowOf(/Item 2/))[3]).toHaveTextContent("None");
  });

  it("says so when the order has no rows", async () => {
    draw([]);
    expect(await screen.findByText("No matches to show")).toBeVisible();
    expect(
      screen.getByText("This order has no customer or item lines to match."),
    ).toBeVisible();
  });

  it("shows the loading state without blocking the checks above it", () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SUPPORT"),
    });
    stubApi();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderWithToasts(
      <ChecksTab
        orderNo={ORDER}
        checks={[]}
        priceMask={null}
        typedHere={false}
        currentPoVersionNo={null}
      />,
      "/",
    );
    expect(screen.getByText("No checks have run yet")).toBeVisible();
    const loading = screen.getByRole("status");
    expect(loading).toHaveAttribute("aria-busy", "true");
    expect(
      within(loading).getByText("Loading the matches"),
    ).toBeInTheDocument();
  });

  it("shows the error with the trace id and retries only this query", async () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SUPPORT"),
    });
    const calls = stubApi({ matchesFail: true });
    renderWithToasts(<OrderMatches orderNo={ORDER} />, "/");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("trace-matches-500");
    const before = calls.length;
    await userEvent.click(
      within(alert).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => {
      expect(calls.length).toBe(before + 1);
    });
    expect(calls.at(-1)).toBe(`GET /api/v1/orders/${ORDER}/matches`);
  });

  it("shows the permission denied state for a 403 and leaves the checks", async () => {
    // Both reads share orders.read, so a real 403 here would mean the role changed mid-session.
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SUPPORT"),
    });
    stubApi({ matchesForbidden: true });
    renderWithToasts(
      <ChecksTab
        orderNo={ORDER}
        checks={[]}
        priceMask={null}
        typedHere={false}
        currentPoVersionNo={null}
      />,
      "/",
    );
    expect(
      await screen.findByText(
        "Your role may not read this order's customer and items.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("No checks have run yet")).toBeVisible();
  });

  // The answer has no money field for any role (the HTTP test compares two roles);
  // this only shows the section draws the same rows for a price-masked role.
  it("draws the same rows for a role whose prices are masked", async () => {
    draw([customerRow, unmatchedItem, plainItem], { role: "WAREHOUSE" });
    const region = await screen.findByRole("region", {
      name: "Customer and item matches",
    });
    expect(region.textContent).not.toMatch(/USD|\d+\.\d{2}/);
  });

  it('shows the section on an order typed in here, below the "Not checked" notice', async () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("SUPPORT"),
    });
    stubApi({ matches: { orderNo: ORDER, rows: [customerRow] } });
    renderWithToasts(
      <ChecksTab
        orderNo={ORDER}
        checks={[]}
        priceMask={null}
        typedHere
        currentPoVersionNo={null}
      />,
      "/",
    );
    const notice = await screen.findByText("Not checked");
    const heading = await screen.findByRole("heading", {
      name: "Customer and items matched on Business Central numbers",
    });
    expect(
      notice.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("has no axe finding", async () => {
    const view = draw([customerRow, unmatchedItem, plainItem]);
    await screen.findByRole("region", { name: "Customer and item matches" });
    expect(await axeViolations(view.container)).toEqual([]);
  });
});
