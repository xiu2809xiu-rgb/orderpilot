import type { Role } from "@orderpilot/shared";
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
import { sessionFor } from "@/test/fixtures";
import {
  loadNamespaces,
  nth,
  renderAt,
  SPECS,
  stubApi,
  taskOn,
  type OrderSpec,
} from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import { entry, flowOf, stubFlow } from "./orderPageTestKit";

/** An order typed in here, submitted, and held by area 2's workflow (prompt 020). */
const HELD: OrderSpec = {
  ...nth(SPECS, 1),
  orderNo: "SO-20261213-0003",
  entered: "submitted",
  orderedDaysAgo: 1,
  workflowLabel: "Fields confirmed",
  workflowOwner: "PRODUCT_MANAGER",
};

const open = (spec: OrderSpec = HELD, query = "") =>
  renderAt(
    <OrderPage orderNo={spec.orderNo} />,
    `/orders/${spec.orderNo}${query}`,
  );

const statusFacts = async () => {
  const stage = await screen.findByText("Current Stage");
  const facts = stage.closest("dl");
  if (!facts) throw new Error("no status facts");
  return facts;
};

const journeyCard = async () => {
  const card = (await screen.findByText("Journey")).closest("section");
  if (!card) throw new Error("no Journey card");
  return card;
};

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

describe("the page of an order typed in here that a team holds", () => {
  it("names the team that holds it and the workflow's stage, and has no notice that nobody does", async () => {
    stubApi({ specs: [HELD] });
    open();
    const facts = await statusFacts();
    expect(within(facts).getByText("Fields confirmed")).toBeVisible();
    expect(within(facts).getByText("Product manager")).toBeVisible();
    expect(within(facts).queryByText("Nobody")).toBeNull();
    expect(within(facts).queryByText("Not set")).toBeNull();
    expect(
      screen.queryByRole("region", {
        name: "Submitted. No team has a task for it",
      }),
    ).toBeNull();
  });

  it("tells the latest act on it, from the workflow's record", async () => {
    stubApi({ specs: [HELD] });
    const confirmed = entry(
      1,
      "2026-12-13T02:10:00.000Z",
      "step.completed",
      { kind: "user", name: "Mei Tan" },
      "Step done: Fields confirmed",
    );
    stubFlow(() => flowOf(HELD.orderNo, { timeline: [confirmed] }));
    open();
    expect(
      await screen.findByText(
        /^Latest: Mei Tan marked Fields confirmed as done/,
      ),
    ).toBeVisible();
  });

  it("names no latest act once the order has moved on without one, as when a PI is taken back", async () => {
    stubApi({ specs: [HELD] });
    const CHECKED_AT = "2026-12-13T02:10:00.000Z";
    const timelineWith = (cameHere: string) => [
      entry(
        1,
        CHECKED_AT,
        "step.completed",
        { kind: "user", name: "Priya Nair" },
        "Step done: Stock checked",
      ),
      entry(
        2,
        cameHere,
        "task.created",
        { kind: "system", name: "OrderPilot" },
        "Task for Support: Pro forma invoice sent",
      ),
    ];
    let timeline = timelineWith(CHECKED_AT);
    stubFlow(() => flowOf(HELD.orderNo, { timeline }));
    const client = createQueryClient();
    renderAt(
      <OrderPage orderNo={HELD.orderNo} />,
      `/orders/${HELD.orderNo}`,
      client,
    );
    expect(
      await screen.findByText(/^Latest: Priya Nair marked Stock checked/),
    ).toBeVisible();

    timeline = timelineWith("2026-12-13T03:00:00.000Z");
    await client.invalidateQueries();
    await waitFor(() => {
      expect(screen.queryByText(/^Latest:/)).toBeNull();
    });
  });

  it("says that it waits for a revised PO while the short-stock hold alone keeps it, and not before", async () => {
    stubApi({ specs: [HELD] });
    let answered: false | null = null;
    stubFlow(() =>
      flowOf(HELD.orderNo, {
        stockCheck: {
          stockCoversOrder: answered,
          lines: [],
          cancellable: answered === false,
        },
      }),
    );
    const client = createQueryClient();
    renderAt(
      <OrderPage orderNo={HELD.orderNo} />,
      `/orders/${HELD.orderNo}`,
      client,
    );
    await statusFacts();
    const WAITS = "On hold until the customer sends a revised PO.";
    expect(screen.queryByText(WAITS, { exact: false })).toBeNull();

    answered = false;
    await client.invalidateQueries();
    expect(await screen.findByText(WAITS, { exact: false })).toBeVisible();
  });

  describe("the way to enter the customer's revised PO", () => {
    const ENTER = "Enter a revised PO";
    const NO_TASK = "You have no open task on this order.";

    /** The order as area 2 answers it: held for short stock alone, or still to be checked. */
    const openAs = (
      role: Role,
      answered: false | null,
      kinds: string[] = [],
    ) => {
      useSessionStore.setState({ status: "active", session: sessionFor(role) });
      stubApi({
        specs: [HELD],
        tasks: kinds.map((kind) => taskOn(HELD.orderNo, kind)),
      });
      stubFlow(() =>
        flowOf(HELD.orderNo, {
          stockCheck: {
            stockCoversOrder: answered,
            lines: [],
            cancellable: answered === false,
          },
        }),
      );
      return open();
    };

    it.each<Role>(["SUPPORT", "PRODUCT_MANAGER"])(
      "stands at the head of an order that waits for it, for the role %s with no task there",
      async (role) => {
        const { container } = openAs(role, false);
        const link = await screen.findByRole("link", { name: ENTER });
        expect(link).toHaveAttribute(
          "href",
          `/orders/${HELD.orderNo}/revised-po`,
        );
        // A link that looks like a button, and it takes the place of the sentence.
        expect(link.closest("button")).toBeNull();
        expect(link).toHaveAttribute("data-variant", "outline");
        expect(screen.queryByText(NO_TASK)).toBeNull();
        expect(await axeViolations(container)).toEqual([]);
      },
    );

    it("is not offered to a role that may not change an order", async () => {
      openAs("WAREHOUSE", false);
      expect(await screen.findByText(NO_TASK)).toBeVisible();
      expect(
        await screen.findByText(
          "On hold until the customer sends a revised PO.",
          {
            exact: false,
          },
        ),
      ).toBeVisible();
      expect(screen.queryByRole("link", { name: ENTER })).toBeNull();
    });

    it("comes after the request: while that is still to be made, the request is the button", async () => {
      openAs("SUPPORT", false, ["REQUEST_PO_REVISION"]);
      expect(
        await screen.findByRole("link", { name: "Ask for a revised PO" }),
      ).toBeVisible();
      expect(
        await screen.findByText(
          "On hold until the customer sends a revised PO.",
          {
            exact: false,
          },
        ),
      ).toBeVisible();
      expect(screen.queryByRole("link", { name: ENTER })).toBeNull();
    });

    it("is not at the head of an order that waits for something else", async () => {
      openAs("SUPPORT", null);
      expect(await screen.findByText(NO_TASK)).toBeVisible();
      expect(screen.queryByRole("link", { name: ENTER })).toBeNull();
    });
  });

  it("says the tracker follows only the demo orders, and links to the order's steps", async () => {
    stubApi({ specs: [HELD] });
    open();
    const card = await journeyCard();
    expect(
      within(card).getByText(/follows only the demo orders for now/),
    ).toBeVisible();
    expect(
      within(card).getByRole("link", { name: "See its steps" }),
    ).toHaveAttribute("href", `/workflows/orders/${HELD.orderNo}`);
    expect(within(card).queryByText(/not in the order flow/)).toBeNull();
  });

  it("still says it has no PO file, because it was typed in here", async () => {
    stubApi({ specs: [HELD] });
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("tab", { name: /Documents/ }));
    expect(
      await screen.findByText(
        "No PO file is stored for an order typed in here.",
      ),
    ).toBeVisible();
  });

  it.each<[string, Partial<OrderSpec>, string]>([
    ["an order a team holds", {}, "Covered"],
    [
      "a cancelled one, which needs none",
      { workflowLabel: "Cancelled", workflowOwner: undefined },
      "Not needed",
    ],
  ])("says of stock on the lines of %s: %s", async (_, patch, words) => {
    const spec = { ...HELD, ...patch };
    stubApi({ specs: [spec] });
    open(spec);
    const lines = await screen.findByRole("region", { name: "Order lines" });
    const line = within(lines).getByRole("row", { name: /I-0001/ });
    expect(within(line).getByText(words)).toBeVisible();
  });

  it("passes the accessibility check", async () => {
    stubApi({ specs: [HELD] });
    const { container } = open();
    await journeyCard();
    expect(await axeViolations(container)).toEqual([]);
  });
});
