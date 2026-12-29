import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { watchWords } from "@/test/watchWords";
import {
  errorBody,
  fakeServer,
  holdBack,
  http,
  HttpResponse,
  renderOrders,
  server,
} from "./orderTestKit";
import {
  DOCUMENT_ID,
  matchedLine,
  refuseSeed,
  seedOf,
  serveSeed,
} from "./seedTestKit";

// What the form of a new order waits for before it opens, and that nothing
// takes it away once it is open.

beforeAll(async () => {
  await i18n.loadNamespaces([
    "orders",
    "directions-orders",
    "directions-parts",
    "common",
    "document-form",
    "form",
    "linesGrid",
    "list-page",
    "components",
  ]);
});
beforeEach(() => {
  localStorage.clear();
  fakeServer();
});

const FROM_PO = `/orders/new?document=${DOCUMENT_ID}`;
const ITEMS = "*/api/v1/master-data/items";
const STOCK = "*/api/v1/master-data/available-stock";
const SEED = "*/api/v1/orders/from-document/:id";

const placeholder = () => document.querySelector(".df-form[aria-busy]");
const panel = () => screen.queryByRole("region", { name: "From the PO" });
const failItems = () => {
  server.use(
    http.get(ITEMS, () =>
      HttpResponse.json(errorBody("INTERNAL_ERROR"), { status: 500 }),
    ),
  );
};

type Client = ReturnType<typeof renderOrders>["client"];
/** How many questions about `words` are on their way. */
const asking = (client: Client, words: string) =>
  client.isFetching({
    predicate: ({ queryKey }) => String(queryKey[0]).includes(words),
  });

describe("a new order started from a PO", () => {
  it("has one placeholder from the first moment to the form", async () => {
    serveSeed(seedOf({ lines: [matchedLine()] }));
    const giveItems = holdBack(ITEMS);
    const giveSeed = holdBack(SEED);
    const giveStock = holdBack(STOCK);
    const { client } = renderOrders(FROM_PO);
    const first = placeholder();
    expect(first).not.toBeNull();
    // How high the panel above them is nobody knows, so no card is named yet.
    expect(first?.querySelector("h2")).toBeNull();
    // The PO is asked for at once, and not after what the page needs itself.
    await waitFor(() => {
      expect(asking(client, "/master-data/items")).toBe(1);
      expect(asking(client, "/orders/from-document")).toBe(1);
    });

    giveSeed();
    await waitFor(() => {
      expect(asking(client, "/available-stock")).toBe(1);
    });
    expect(placeholder()).toBe(first);
    giveStock();
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    // Whether prices are masked is not known yet.
    expect(placeholder()).toBe(first);
    giveItems();
    await waitFor(() => {
      expect(panel()).toBeVisible();
    });
    expect(placeholder()).toBeNull();
  });

  it("waits for what is known of its lines after a first try that failed, too", async () => {
    const user = userEvent.setup();
    refuseSeed(500, "INTERNAL_ERROR");
    const { client } = renderOrders(FROM_PO);
    await screen.findByText("trace-seed-7");
    serveSeed(seedOf({ lines: [matchedLine()] }));
    const giveStock = holdBack(STOCK);
    const page = watchWords();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(asking(client, "/available-stock")).toBe(1);
      expect(client.isFetching()).toBe(1);
    });
    expect(placeholder()).not.toBeNull();
    expect(panel()).toBeNull();
    giveStock();
    expect(await screen.findByText("40 PCS available")).toBeVisible();
    expect(panel()).toBeVisible();
    expect(page.went("Not known")).toBe(false);
  });

  it("says so when the items cannot be read, and opens on the next try", async () => {
    const user = userEvent.setup();
    serveSeed();
    failItems();
    renderOrders(FROM_PO);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(panel()).toBeNull();
    fakeServer();
    serveSeed();
    await user.click(again);
    await waitFor(() => {
      expect(panel()).toBeVisible();
    });
  });
});

describe("the form of a new order that is open", () => {
  it.each([
    ["a plain one", "/orders/new", /PO number/],
    ["one started from a PO", FROM_PO, "Quantity, line 1"],
  ])(
    "stays, with what was typed, when the items cannot be read later: %s",
    async (_, path, name) => {
      const user = userEvent.setup();
      serveSeed();
      const { client } = renderOrders(path);
      const field = await screen.findByRole("textbox", { name });
      await user.clear(field);
      await user.type(field, "7740");
      failItems();
      await act(() => client.invalidateQueries());
      expect(
        client
          .getQueryCache()
          .getAll()
          .filter((query) => query.state.status === "error"),
      ).not.toHaveLength(0);
      expect(field).toBeInTheDocument();
      expect(field).toHaveValue("7740");
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    },
  );
});
