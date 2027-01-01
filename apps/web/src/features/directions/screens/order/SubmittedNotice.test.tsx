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
import type { Role, Session } from "@orderpilot/shared";
import { useSessionStore } from "@/stores/session";
import { sessionFor, sessionWith } from "@/test/fixtures";
import {
  loadNamespaces,
  nth,
  renderAt,
  SPECS,
  stubApi,
  type OrderSpec,
} from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import { markSubmittedFocus } from "./submittedFocus";

const NO = "SO-20261108-0002";
const TYPED: OrderSpec = {
  ...nth(SPECS, 1),
  orderNo: NO,
  entered: "submitted",
  orderedDaysAgo: 2,
};

const open = (spec: OrderSpec = TYPED, query = "") =>
  renderAt(
    <OrderPage orderNo={spec.orderNo} />,
    `/orders/${spec.orderNo}${query}`,
  );

const notice = () =>
  screen.findByRole("region", { name: "Submitted. No team has a task for it" });

function signIn(who: Role | Session) {
  useSessionStore.setState({
    status: "active",
    session: typeof who === "string" ? sessionFor(who) : who,
  });
}
/** Support, who may read the audit trail as well. */
const READS_THE_AUDIT_TRAIL = sessionWith("SUPPORT", "audit.read");

beforeAll(loadNamespaces);

beforeEach(() => {
  signIn("SUPPORT");
});

afterEach(() => {
  vi.unstubAllGlobals();
  // The mark is module state: point it at an order no test opens.
  markSubmittedFocus("none");
});

describe("the notice of a submitted order", () => {
  it("says submitted, not approved and no team has a task for a stored submitted order with no status", async () => {
    stubApi({ specs: [TYPED] });
    open();
    const region = await notice();
    expect(within(region).getByText(/It is not approved\./)).toBeVisible();
    expect(
      within(region).getByText(/it does not appear in the Order tracker/),
    ).toBeVisible();
    expect(within(region).getByText(/counts as an open order/)).toBeVisible();
    // A labelled region the page does not announce a second time, after the toast.
    expect(region.closest("[aria-live]")).toBeNull();
    expect(region).not.toHaveAttribute("role", "status");
    expect(region).not.toHaveAttribute("role", "alert");
  });

  it("says nothing of a workflow to a person", async () => {
    stubApi({ specs: [TYPED] });
    open();
    const region = await notice();
    expect(region.textContent).not.toMatch(/workflow/i);
  });

  it("adds the mistake paragraph for a role that may edit and leaves it out for a reader", async () => {
    stubApi({ specs: [TYPED] });
    const view = open();
    const region = await notice();
    expect(
      within(region).getByText(
        /If it was submitted by mistake: OrderPilot cannot cancel it, and its PO number stays with it\. If the customer sends a corrected PO with the same number, press Enter a revised PO under Versions\./,
      ),
    ).toBeVisible();
    view.unmount();
    signIn("WAREHOUSE");
    stubApi({ specs: [TYPED] });
    open();
    const reader = await notice();
    expect(within(reader).queryByText(/submitted by mistake/)).toBeNull();
  });

  it.each([
    ["a draft", { entered: "draft" as const }],
    ["a void order", { entered: "void" as const }],
    ["an order the workflow holds", { workflowLabel: "Waiting for payment" }],
  ])("shows no notice for %s", async (_name, over) => {
    const spec = { ...TYPED, ...over };
    stubApi({ specs: [spec] });
    open(spec);
    await screen.findByRole("heading", { level: 1, name: NO });
    expect(
      screen.queryByRole("region", {
        name: "Submitted. No team has a task for it",
      }),
    ).toBeNull();
  });

  it("shows no notice for a sample", async () => {
    const sample = nth(SPECS, 0);
    stubApi();
    open(sample);
    await screen.findByRole("heading", { level: 1, name: sample.orderNo });
    expect(screen.queryByText(/No team has a task for it/)).toBeNull();
  });

  it("links to the activity tab, scrolls and focuses the panel", async () => {
    // jsdom has no scrollIntoView: a stand-in says whether the page asked.
    const scroll = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scroll;
    try {
      stubApi({ specs: [TYPED] });
      const user = userEvent.setup();
      open();
      const region = await notice();
      await user.click(
        within(region).getByRole("link", {
          name: "See who submitted it, and when",
        }),
      );
      const panel = await screen.findByRole("tabpanel", { name: "Activity" });
      await waitFor(() => {
        expect(panel).toHaveFocus();
      });
      expect(scroll).toHaveBeenCalled();
      expect(screen.getByRole("tab", { name: /Activity/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    } finally {
      Reflect.deleteProperty(window.HTMLElement.prototype, "scrollIntoView");
    }
  });

  it("offers the audit trail of the order to a role that may read it, and not to one that may not", async () => {
    signIn(READS_THE_AUDIT_TRAIL);
    stubApi({ specs: [TYPED] });
    const view = open();
    const region = await notice();
    expect(
      within(region).getByRole("link", {
        name: `View audit trail for order ${NO}`,
      }),
    ).toHaveAttribute("href", `/audit?entity=Order&id=${NO}`);
    view.unmount();
    signIn("SUPPORT");
    stubApi({ specs: [TYPED] });
    open();
    const other = await notice();
    expect(
      within(other).queryByRole("link", { name: /audit trail/ }),
    ).toBeNull();
  });

  it("gives the audit link the same touch height as the activity link beside it", async () => {
    signIn(READS_THE_AUDIT_TRAIL);
    stubApi({ specs: [TYPED] });
    open();
    const region = await notice();
    const classes = (name: string | RegExp) =>
      within(region).getByRole("link", { name }).className.split(" ");
    expect(classes(/audit trail/)).toContain("pointer-coarse:min-h-11");
    expect(classes(/See who submitted/)).toContain("pointer-coarse:min-h-11");
  });

  it("colours both links with the notice's info colour, as its other words, and not with the teal of a link", async () => {
    signIn(READS_THE_AUDIT_TRAIL);
    stubApi({ specs: [TYPED] });
    open();
    const region = await notice();
    for (const name of [/See who submitted/, /audit trail/]) {
      const link = within(region).getByRole("link", { name });
      expect(link.className.split(" ")).toContain("text-(--info)");
      expect(link.className.split(" ")).not.toContain("text-primary");
    }
  });

  it("takes focus once after a submit and not on a later visit or a reload (the mark expires)", async () => {
    stubApi({ specs: [TYPED] });
    markSubmittedFocus(NO);
    const first = open();
    const region = await notice();
    await waitFor(() => {
      expect(region).toHaveFocus();
    });
    first.unmount();
    // The mark was taken: the same page, opened again, does not pull focus.
    const second = open();
    const again = await notice();
    expect(again).not.toHaveFocus();
    second.unmount();
    // A mark older than ten seconds is not taken either.
    const now = Date.now();
    markSubmittedFocus(NO);
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 11_000);
    try {
      open();
      const late = await notice();
      expect(late).not.toHaveFocus();
    } finally {
      clock.mockRestore();
    }
  });

  it("shows no price to a masked role", async () => {
    signIn("WAREHOUSE");
    stubApi({ specs: [TYPED], masked: true });
    open();
    const region = await notice();
    expect(region.textContent).not.toMatch(/\d/);
    await screen.findByRole("table", { name: "Lines of the order" });
    for (const hidden of ["15,676.34", "15676.34", "169.19", "553.93"]) {
      expect(document.body.textContent).not.toContain(hidden);
    }
  });
});

describe("what the page asks for", () => {
  it("does not ask the tracker or the flow for a stored submitted order with no status", async () => {
    const calls = stubApi({ specs: [TYPED], flowDocuments: [] });
    open();
    await notice();
    await screen.findByRole("table", { name: "Lines of the order" });
    expect(
      calls.filter((call) => call.includes("/tracker/orders/SO-")),
    ).toEqual([]);
    expect(calls.filter((call) => call.includes("/workflows/orders/"))).toEqual(
      [],
    );
  });

  it("asks the flow, and never the tracker, when the order has a status (#616)", async () => {
    const spec = { ...TYPED, workflowLabel: "Waiting for payment" };
    const calls = stubApi({ specs: [spec] });
    open(spec);
    await screen.findByRole("heading", { level: 1, name: NO });
    await waitFor(() => {
      expect(
        calls.some((call) => call.includes(`/workflows/orders/${NO}/flow`)),
      ).toBe(true);
    });
    await screen.findByRole("table", { name: "Lines of the order" });
    expect(
      calls.filter((call) => call.includes("/tracker/orders/SO-")),
    ).toEqual([]);
  });
});

describe("the notice of a submitted order a team holds (prompt 020)", () => {
  const HELD: OrderSpec = {
    ...TYPED,
    workflowLabel: "Fields confirmed",
    workflowOwner: "PRODUCT_MANAGER",
  };
  const heldNotice = () =>
    screen.findByRole("region", {
      name: "Submitted. Held at Product manager",
    });

  it("is shown straight after the submit, names the team, says it is not approved, and takes focus", async () => {
    stubApi({ specs: [HELD] });
    markSubmittedFocus(NO);
    open(HELD);
    const region = await heldNotice();
    expect(region).toHaveTextContent("It is not approved.");
    expect(region).toHaveTextContent("Its next task is with Product manager");
    expect(region).not.toHaveTextContent(/No team has a task/);
    await waitFor(() => {
      expect(region).toHaveFocus();
    });
  });

  it("tells a role that edits orders what a mistake means: Support may cancel it while it is short on stock", async () => {
    stubApi({ specs: [HELD] });
    markSubmittedFocus(NO);
    const view = open(HELD);
    const region = await heldNotice();
    expect(
      within(region).getByText(
        /submitted by mistake: Support can cancel it on its steps page, but only while it is held for short stock\. .* press Enter a revised PO under Versions\./,
      ),
    ).toBeVisible();
    expect(region).not.toHaveTextContent(/OrderPilot cannot cancel it/);
    view.unmount();

    signIn("WAREHOUSE");
    stubApi({ specs: [HELD] });
    markSubmittedFocus(NO);
    open(HELD);
    const reader = await heldNotice();
    expect(reader).not.toHaveTextContent(/submitted by mistake/);
  });

  it("is not shown on a later visit or after a reload", async () => {
    stubApi({ specs: [HELD] });
    open(HELD);
    await screen.findByRole("heading", { level: 1, name: NO });
    await screen.findByRole("table", { name: "Lines of the order" });
    expect(screen.queryByRole("region", { name: /^Submitted\./ })).toBeNull();
  });
});
