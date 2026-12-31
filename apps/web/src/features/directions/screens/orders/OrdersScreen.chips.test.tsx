import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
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
import { holdTimers } from "@/test/holdTimers";
import OrdersScreen from "./OrdersScreen";
import {
  loadNamespaces,
  nth,
  openFilters,
  pressFold,
  renderAt,
  showOrders,
  stubApi,
} from "./ordersTestKit";

// The chips of the Orders filters: the status chips that write several
// statuses into the address, the pills that name them, and the small movements
// that answer a press. The movement itself is judged in a browser; what is held
// here is that the states, the words and the focus are the same whatever moves.

const PAYMENT = "sample-awaiting-payment";
const MISMATCH = "sample-packing-list-mismatch";

function Probe() {
  const { pathname, search } = useLocation();
  return <output aria-label="here">{`${pathname}${search}`}</output>;
}

const here = () => screen.getByLabelText("here").textContent;
const statusInAddress = () =>
  new URLSearchParams(here().split("?")[1] ?? "").get("status");

function open(path = "/orders") {
  return renderAt(
    <>
      <Probe />
      <OrdersScreen />
    </>,
    path,
  );
}

/** The table's body rows, once the orders have arrived. */
async function bodyRows(): Promise<HTMLElement[]> {
  await screen.findAllByRole("link", { name: /^SO-[\w-]+$/ });
  return within(nth(screen.getAllByRole("table"), 0))
    .getAllByRole("row")
    .slice(1);
}

/** Opens the Filters panel at its status chips and returns the group of them. */
async function openStatuses(user: ReturnType<typeof userEvent.setup>) {
  const panel = await openFilters(user);
  const group = within(panel).getByRole("group", { name: "Statuses" });
  // Several statuses in force open the fold by themselves.
  if (!group.closest("details")?.open) await pressFold(user, "More filters");
  expect(group).toBeVisible();
  return group;
}

/** The filter button's badge: it is on the page, behind the panel when that is open. */
const badge = (words: string) => screen.getByLabelText(words);

/** The picture of a cleared pill goes after this long at the latest, so it is held. */
const holdGhosts = () => holdTimers(400);
const pills = () => screen.getByRole("list", { name: "Filters in force" });
const remove = (name: string) =>
  within(pills()).getByRole("button", { name: `Remove filter: ${name}` });

function stubReducedMotion() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeAll(loadNamespaces);

beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
  stubApi();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the status chips", () => {
  it("write the statuses pressed into the address as a comma list, and narrow the list to them", async () => {
    const user = userEvent.setup();
    open();
    await bodyRows();
    const group = await openStatuses(user);
    // Pressed in the other order: the address keeps the lifecycle's own.
    await user.click(
      within(group).getByRole("button", {
        name: "Packing list differs from the PO",
      }),
    );
    await user.click(
      within(group).getByRole("button", { name: "Waiting for payment" }),
    );
    expect(statusInAddress()).toBe(`${PAYMENT},${MISMATCH}`);
    for (const name of [
      "Waiting for payment",
      "Packing list differs from the PO",
    ]) {
      const chip = within(group).getByRole("button", { name });
      expect(chip).toHaveAttribute("aria-pressed", "true");
      // The check stays, in the slot that is always there.
      expect(chip.querySelector(".chip-slot")).toHaveAttribute(
        "data-on",
        "true",
      );
      expect(chip.querySelector(".chip-slot svg.lucide-check")).not.toBeNull();
    }
    await showOrders(user);
    const rows = await waitFor(async () => {
      const found = await bodyRows();
      expect(found).toHaveLength(2);
      return found;
    });
    expect(
      rows
        .map((row) => within(row).getAllByRole("link")[0]?.textContent)
        .sort(),
    ).toEqual(["SO-0001", "SO-0003"]);
  });

  it("take a status off when it is pressed again, and no filter is left when the last goes", async () => {
    holdGhosts();
    const user = userEvent.setup();
    open(`/orders?status=${PAYMENT}%2C${MISMATCH}`);
    await bodyRows();
    const group = await openStatuses(user);
    const payment = within(group).getByRole("button", {
      name: "Waiting for payment",
    });
    expect(payment).toHaveAttribute("aria-pressed", "true");
    await user.click(payment);
    expect(payment).toHaveAttribute("aria-pressed", "false");
    expect(payment.querySelector(".chip-slot")).toHaveAttribute(
      "data-on",
      "false",
    );
    expect(statusInAddress()).toBe(MISMATCH);
    await user.click(
      within(group).getByRole("button", {
        name: "Packing list differs from the PO",
      }),
    );
    expect(statusInAddress()).toBeNull();
    // The fold was opened by the filters it holds, and stays open without them.
    expect(group).toBeVisible();
    await showOrders(user);
    // No pill is left but the picture of the one on its way out, with its last words.
    expect(document.querySelector("[data-chip]")).toBeNull();
    expect(
      document.querySelector("[data-leaving] [data-label]"),
    ).toHaveAttribute("data-label", "Status: Packing list differs from the PO");
  });

  it("are named by one applied pill, in the lifecycle's order, and count as one filter on the button", async () => {
    const user = userEvent.setup();
    open();
    await bodyRows();
    const group = await openStatuses(user);
    await user.click(
      within(group).getByRole("button", { name: "Waiting for payment" }),
    );
    await user.click(
      within(group).getByRole("button", {
        name: "Packing list differs from the PO",
      }),
    );
    expect(badge("1 filter is on")).toHaveTextContent("1");
    await showOrders(user);
    expect(
      within(pills()).getByText(
        "Status: Waiting for payment, Packing list differs from the PO",
      ),
    ).toBeVisible();
  });

  it("choose the status in the Stage and status list too, when there is one", async () => {
    const user = userEvent.setup();
    open();
    await bodyRows();
    const group = await openStatuses(user);
    await user.click(
      within(group).getByRole("button", { name: "Waiting for payment" }),
    );
    expect(
      screen.getByRole("combobox", { name: "Stage and status" }),
    ).toHaveTextContent("Waiting for payment");
  });

  it("have no accessibility violation, open in the panel and beside a pill that leaves", async () => {
    holdGhosts();
    const user = userEvent.setup();
    open(`/orders?status=${PAYMENT}%2C${MISMATCH}&overdue=true`);
    await bodyRows();
    await openStatuses(user);
    // The panel is drawn in a portal, so the whole body is read.
    expect(await axeViolations(document.body)).toEqual([]);
    await showOrders(user);
    await user.click(remove("Past due"));
    expect(document.querySelectorAll("[data-leaving]")).toHaveLength(1);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("name the first three and count the rest when a pill would be too long", async () => {
    open(
      "/orders?status=sample-po-received%2Csample-extracted-awaiting-review%2Csample-short-stock%2Csample-pending-approval%2Csample-pi-to-send",
    );
    await bodyRows();
    expect(
      within(pills()).getByText(
        "Status: PO received, Fields awaiting review, Short on stock and 2 more",
      ),
    ).toBeVisible();
  });

  it("stand open from the start for a pair of statuses that is not a whole stage, and the list above says several", async () => {
    const user = userEvent.setup();
    open(`/orders?status=${PAYMENT}%2C${MISMATCH}`);
    await bodyRows();
    const panel = await openFilters(user);
    expect(
      within(panel).getByRole("button", { name: "Waiting for payment" }),
    ).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "Stage and status" }),
    ).toHaveTextContent("Several statuses");
  });
});

describe("the count on the Filters button", () => {
  it("bumps when a filter is added and says the same words as before", async () => {
    const user = userEvent.setup();
    open();
    await bodyRows();
    await openFilters(user);
    await user.click(screen.getByRole("button", { name: "Past due" }));
    const one = badge("1 filter is on");
    expect(one).toHaveTextContent("1");
    await user.click(screen.getByRole("button", { name: "Has exceptions" }));
    const two = badge("2 filters are on");
    expect(two).toHaveTextContent("2");
    expect(two).toHaveAttribute("data-bump");
  });

  it("does not bump under reduced motion, with the same number and words", async () => {
    stubReducedMotion();
    const user = userEvent.setup();
    open();
    await bodyRows();
    await openFilters(user);
    await user.click(screen.getByRole("button", { name: "Past due" }));
    await user.click(screen.getByRole("button", { name: "Has exceptions" }));
    const two = badge("2 filters are on");
    expect(two).toHaveTextContent("2");
    expect(two).not.toHaveAttribute("data-bump");
  });
});

describe("the yes or no chips of Orders", () => {
  it("flip aria-pressed when pressed, and keep the check in a slot that is always there", async () => {
    const user = userEvent.setup();
    open();
    await bodyRows();
    await openFilters(user);
    const chip = screen.getByRole("button", { name: "Past due" });
    const slot = chip.querySelector(".chip-slot");
    expect(slot).not.toBeNull();
    expect(chip).toHaveAttribute("aria-pressed", "false");
    await user.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(chip.querySelector(".chip-slot")).toBe(slot);
    expect(slot).toHaveAttribute("data-on", "true");
    expect(slot?.querySelector("svg.lucide-check")).not.toBeNull();
  });
});

describe("a cleared applied pill", () => {
  const THREE = `/orders?status=sample-closed&overdue=true&exceptionsOnly=true`;
  const ghosts = () => document.querySelectorAll("[data-leaving]");

  it("fades out where it stood, leaves the DOM, and focus goes to the next pill and then to Clear filters", async () => {
    holdGhosts();
    const user = userEvent.setup();
    open(THREE);
    await screen.findByRole("list", { name: "Filters in force" });
    await user.click(remove("Past due"));
    // The list is already filtered by the rest; what stays is a picture.
    expect(ghosts()).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Remove filter: Past due" }),
    ).toBeNull();
    expect(remove("Has exceptions")).toHaveFocus();
    endAnimation(must(ghosts()[0]));
    expect(ghosts()).toHaveLength(0);
    await user.click(remove("Has exceptions"));
    expect(screen.getByRole("button", { name: "Clear filters" })).toHaveFocus();
  });

  it("takes Clear filters with it at once when only the pill of a sort is left", async () => {
    holdGhosts();
    const user = userEvent.setup();
    open("/orders?overdue=true&sort=shipmentDate&dir=asc");
    await screen.findByRole("list", { name: "Filters in force" });
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeVisible();
    await user.click(remove("Past due"));
    // Its picture is still fading, and there is no filter left to clear.
    expect(ghosts()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(
      within(pills()).getByRole("button", { name: "Remove sort: Ship date" }),
    ).toHaveFocus();
  });

  it("fades with the whole row as one picture, Clear filters too, when that takes them all", async () => {
    holdGhosts();
    const user = userEvent.setup();
    open(THREE);
    await screen.findByRole("list", { name: "Filters in force" });
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(ghosts()).toHaveLength(3);
    const row = must(document.querySelector(".od-applied") ?? undefined);
    expect(row).toHaveAttribute("aria-hidden", "true");
    expect(within(row as HTMLElement).getByText("Clear filters")).toBeVisible();
  });

  it("goes at once under reduced motion, with focus on the next pill", async () => {
    stubReducedMotion();
    const user = userEvent.setup();
    open(THREE);
    await screen.findByRole("list", { name: "Filters in force" });
    await user.click(remove("Past due"));
    expect(ghosts()).toHaveLength(0);
    expect(remove("Has exceptions")).toHaveFocus();
  });

  it("sends focus up to the filters, not the page top, when Clear filters takes the row away", async () => {
    const user = userEvent.setup();
    open(THREE);
    await screen.findByRole("list", { name: "Filters in force" });
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveFocus();
    expect(screen.queryByRole("list", { name: "Filters in force" })).toBeNull();
  });
});

/** See chips.test.tsx: jsdom has no AnimationEvent, so React listens for the prefixed name. */
function endAnimation(element: Element) {
  fireEvent.animationEnd(element);
  fireEvent(element, new Event("webkitAnimationEnd", { bubbles: true }));
}

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Expected a value in the test.");
  return value;
}
