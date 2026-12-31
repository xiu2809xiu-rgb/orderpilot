import { QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { entry, flowOf, step, stubFlow } from "../../order/orderPageTestKit";
import { ALL_DONE, type OrderRow } from "../orderRow";
import {
  amount,
  loadNamespaces,
  makeRow,
  renderAt,
  stubApi,
} from "../ordersTestKit";
import { OrderPeek } from "./OrderPeek";

const roleLabel = (role: string) => i18n.t(`common:roles.${role}`);

/** The panel over a list of its own, as the Orders screen holds it. */
function Panel({
  rows,
  listed = true,
}: {
  rows: readonly OrderRow[];
  /** False once a refresh has taken the order out of the list. */
  listed?: boolean;
}) {
  const [at, setAt] = useState<number | null>(0);
  return (
    <OrderPeek
      row={at === null ? null : (rows[at] ?? null)}
      position={listed && at !== null ? at + 1 : null}
      total={rows.length}
      roleLabel={roleLabel}
      onStep={(delta) => {
        setAt((now) => (now ?? 0) + delta);
      }}
      onClose={() => {
        setAt(null);
      }}
    />
  );
}

const open = (...rows: OrderRow[]) => {
  renderAt(<Panel rows={rows} />, "/orders");
  return screen.getByRole("dialog");
};

const stepNamed = (panel: HTMLElement, words: RegExp) =>
  within(panel).getByRole("tab", { name: words });
const chosen = (panel: HTMLElement) =>
  within(panel).getByRole("tab", { selected: true });

/** An order entered here that a team has. */
const RUNNING = makeRow({
  orderNo: "SO-20261227-0003",
  source: "stored",
  captureState: "submitted",
  status: null,
  overdue: null,
  step: null,
  workflowStatus: "Fields confirmed",
  ownerRole: "PRODUCT_MANAGER",
});

/**
 * Radix keeps a closing panel in the page until its animation ends, and jsdom
 * has none: this gives it the two the stylesheet has, so that a test can see
 * what the panel says on its way out.
 */
function holdLeavingPanel(): void {
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation(
    (node, pseudo) =>
      new Proxy(real(node, pseudo), {
        get(style, name) {
          if (name === "animationName") {
            return node.getAttribute("data-state") === "closed"
              ? "side-sheet-out"
              : "side-sheet-in";
          }
          const value: unknown = Reflect.get(style, name);
          if (typeof value !== "function") return value;
          return (...args: unknown[]): unknown =>
            Reflect.apply(value, style, args);
        },
      }),
  );
}

/** Answers one order's timeline with a refusal the page does not know by name. */
function failTimeline(): { mend: () => void } {
  const inner = globalThis.fetch;
  let failing = true;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = input instanceof Request ? input.url : String(input);
      if (!failing || !/\/tracker\/orders\/SO-[\w-]+$/.test(path)) {
        return inner(input, init);
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            error: {
              code: "RATE_LIMITED",
              message: "x",
              details: null,
              traceId: "trace-timeline",
            },
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        ),
      );
    }),
  );
  return {
    mend: () => {
      failing = false;
    },
  };
}

beforeAll(loadNamespaces);

beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("an order in the side panel", () => {
  it("says the problem first, then the nine steps, then three facts and the way to its page", async () => {
    stubApi();
    const panel = open(
      makeRow({
        ownerRole: "LOGISTICS",
        overdue: {
          overdue: true,
          daysOverdue: 10,
          reason: "Bill of lading was due on 17 Dec 2026",
        },
      }),
    );
    // A screen reader hears the number and then the same sentence.
    expect(panel).toHaveAccessibleName("SO-0001");
    expect(panel).toHaveAccessibleDescription(
      "10 days late, waiting on Logistics",
    );
    expect(within(panel).getByText("10 days late")).toHaveClass(
      "text-destructive",
    );
    expect(within(panel).getByText("Alpha Traders")).toBeVisible();
    expect(
      within(panel).getByText("Bill of lading was due on 17 Dec 2026"),
    ).toBeVisible();
    expect(within(panel).getAllByRole("tab")).toHaveLength(9);
    expect(
      within(panel)
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toEqual(["Value", "Ship date", "PO number"]);
    const facts = within(panel)
      .getAllByRole("definition")
      .map((fact) => fact.textContent);
    expect(facts[0]).toBe("USD 7,960.80");
    expect(facts[1]).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(facts[2]).toBe("PO-AE-4261");
    // What scrolls, when a short window makes it, has a name of its own.
    expect(
      within(panel).getByRole("region", { name: "Order summary" }),
    ).toContainElement(within(panel).getByText("PO-AE-4261"));
    expect(
      within(panel).getByRole("link", { name: "Open order" }),
    ).toHaveAttribute("href", "/orders/SO-0001");
    // What it says, in the order it says it.
    const words = panel.textContent;
    const places = ["10 days late", "Payment received", "PO number"].map(
      (word) => words.indexOf(word),
    );
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places.every((place) => place >= 0)).toBe(true);
    await waitFor(() => {
      expect(within(panel).getByText(/^Since/)).toBeVisible();
    });
  });

  it("says so when no ship date is set", () => {
    stubApi();
    const panel = open(makeRow({ shipmentDate: null }));
    expect(
      within(panel)
        .getAllByRole("definition")
        .map((fact) => fact.textContent)[1],
    ).toBe("Not set");
  });

  it("follows the list behind it: the same order, now at another place", () => {
    stubApi();
    const row = makeRow();
    const panelAt = (position: number | null, total: number) => (
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter>
          <OrderPeek
            row={row}
            position={position}
            total={total}
            roleLabel={roleLabel}
            onStep={vi.fn()}
            onClose={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { rerender } = render(panelAt(1, 4));
    expect(screen.getByText("1 of 4")).toBeVisible();
    rerender(panelAt(2, 4));
    expect(screen.getByText("2 of 4")).toBeVisible();
    rerender(panelAt(2, 3));
    expect(screen.getByText("2 of 3")).toBeVisible();
  });

  it("hides the value from a role that may not see it, and says so", async () => {
    stubApi({ masked: true });
    const panel = open(
      makeRow({ amount: amount("7960.80", true) as OrderRow["amount"] }),
    );
    expect(within(panel).getByText("Hidden")).toBeVisible();
    expect(panel.textContent).not.toContain("7,960.80");
    await waitFor(() => {
      expect(within(panel).getByText(/^Since/)).toBeVisible();
    });
  });

  it("has no accessibility violations", async () => {
    stubApi();
    const panel = open(makeRow(), makeRow({ orderNo: "SO-0002" }));
    await within(panel).findByText(/^Since/);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("the nine steps in the side panel", () => {
  it("draws the line at once from the list and leaves only the words of a step to load", () => {
    stubApi();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => undefined)),
    );
    const panel = open(makeRow());
    const line = within(panel).getByRole("tablist", {
      name: "Sales order journey",
    });
    const all = within(line).getAllByRole("tab");
    // A step that is done has a tick in its mark, every other one its number.
    expect(all.map((one) => one.textContent)).toEqual([
      "",
      "",
      "",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
    ]);
    expect(all.map((one) => one.querySelector("svg") !== null)).toEqual(
      all.map((_, index) => index < 3),
    );
    const now = chosen(panel);
    // Late stands on the step it is at, and on no other.
    expect(all.filter((one) => one.hasAttribute("data-late"))).toEqual([now]);
    expect(now).toHaveAccessibleName(
      "Step 4 of 9: Payment received, Now, late",
    );
    expect(now).toHaveAttribute("aria-current", "step");
    expect(stepNamed(panel, /^Step 3 of 9/)).toHaveAccessibleName(
      "Step 3 of 9: PI generated and sent, Done",
    );
    expect(stepNamed(panel, /^Step 5 of 9/)).toHaveAccessibleName(
      "Step 5 of 9: Goods packed, Later",
    );
    const details = within(panel).getByRole("tabpanel");
    expect(within(details).getByText("Payment received")).toBeVisible();
    expect(within(details).getByText("Now, late")).toHaveClass(
      "text-destructive",
    );
    expect(details.querySelector("[data-slot='skeleton']")).not.toBeNull();
    expect(within(details).queryByText(/Since/)).toBeNull();
  });

  it("says nothing of people and days until the order's own record has said how long it waits", async () => {
    stubApi();
    let answer: (response: Response) => void = () => undefined;
    const inner = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const path = input instanceof Request ? input.url : String(input);
        return path.endsWith("/flow") && path.includes("/workflows/orders/")
          ? new Promise<Response>((resolve) => {
              answer = resolve;
            })
          : inner(input, init);
      }),
    );
    const user = userEvent.setup();
    const client = createQueryClient();
    renderAt(<Panel rows={[makeRow()]} />, "/orders", client);
    const panel = screen.getByRole("dialog");
    const waits = () => panel.querySelector("[data-slot='skeleton']") !== null;
    await user.click(stepNamed(panel, /PO received/));
    // The tracker has answered: only the record is still on its way.
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    expect(waits()).toBe(true);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    answer(
      Response.json(
        flowOf("SO-0001", {
          steps: [{ ...step("pi-sent", "done"), completedAt: yesterday }],
        }),
      ),
    );
    expect(await within(panel).findByText(/^System, /)).toBeVisible();
    expect(waits()).toBe(false);
    // Late is still said once the line has loaded.
    expect(stepNamed(panel, /Payment received/)).toHaveAccessibleName(
      "Step 4 of 9: Payment received, Now, late",
    );
  });

  it("shows the details of the step that is pressed, under the line", async () => {
    stubApi();
    const user = userEvent.setup();
    const panel = open(makeRow());
    await within(panel).findByText(/^Since/);
    await user.click(stepNamed(panel, /PO received/));
    const details = within(panel).getByRole("tabpanel");
    expect(within(details).getByText("PO received")).toBeVisible();
    expect(within(details).getByText("Done")).toBeVisible();
    expect(within(details).getByText("Done")).not.toHaveClass(
      "text-destructive",
    );
    expect(within(details).getByText(/^System, /)).toBeVisible();
    // The order is still where it is: only what is shown moved.
    expect(stepNamed(panel, /Payment received/)).toHaveAttribute(
      "aria-current",
      "step",
    );
    expect(chosen(panel)).toHaveAccessibleName(/^Step 1 of 9/);
  });

  it("asks for no keyboard's ring around a step that is pressed", () => {
    stubApi();
    const panel = open(makeRow());
    const pressed = stepNamed(panel, /PO received/);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    fireEvent.mouseDown(pressed);
    expect(focus.mock.calls[0]).toEqual([{ focusVisible: false }]);
    expect(focus.mock.contexts[0]).toBe(pressed);
    focus.mockRestore();
  });

  it("walks along the line with the arrow keys", async () => {
    stubApi();
    const user = userEvent.setup();
    const panel = open(makeRow());
    await within(panel).findByText(/^Since/);
    // One stop for the whole line, at the step in view.
    chosen(panel).focus();
    await user.keyboard("{ArrowRight}");
    expect(stepNamed(panel, /Goods packed/)).toHaveFocus();
    expect(
      within(within(panel).getByRole("tabpanel")).getByText("Goods packed"),
    ).toBeVisible();
    await user.keyboard("{Home}");
    expect(chosen(panel)).toHaveAccessibleName(/^Step 1 of 9/);
    await user.keyboard("{End}");
    expect(chosen(panel)).toHaveAccessibleName(/^Step 9 of 9/);
  });

  it("opens a finished order on its last step, with none of them current", async () => {
    stubApi();
    const panel = open(
      makeRow({
        orderNo: "SO-0004",
        step: ALL_DONE,
        overdue: { overdue: false, daysOverdue: 0, reason: null },
        status: { code: "sample-closed", label: "Closed" },
      }),
    );
    expect(chosen(panel)).toHaveAccessibleName(
      "Step 9 of 9: AWB/BL and permit, Done",
    );
    expect(panel.querySelector("[aria-current]")).toBeNull();
    await waitFor(() => {
      expect(panel.querySelector("[data-slot='skeleton']")).toBeNull();
    });
  });

  it("tells a role the tracker refuses why there are no steps, and shows no fault", async () => {
    stubApi({ trackerForbidden: true });
    const panel = open(makeRow());
    expect(
      await within(panel).findByText(
        "The journey comes from the order tracker, which your role cannot read.",
      ),
    ).toBeVisible();
    expect(within(panel).queryByRole("tab")).toBeNull();
    expect(within(panel).queryByRole("alert")).toBeNull();
  });

  it("says so for an order the tracker does not know", async () => {
    stubApi();
    const panel = open(makeRow({ orderNo: "SO-7777" }));
    expect(
      await within(panel).findByText(/the tracker does not know it/),
    ).toBeVisible();
    expect(within(panel).queryByRole("tab")).toBeNull();
  });

  it("shows a fault with its trace id, and the steps once it is asked again", async () => {
    stubApi();
    const { mend } = failTimeline();
    const user = userEvent.setup();
    const panel = open(makeRow());
    expect(await within(panel).findByText(/trace-timeline/)).toBeVisible();
    // The problem and the facts came with the list: they are still there.
    expect(within(panel).getByText("3 days late")).toBeVisible();
    expect(within(panel).getByText("PO-AE-4261")).toBeVisible();
    mend();
    await user.click(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByText(/^Since/)).toBeVisible();
    expect(within(panel).queryByText(/trace-timeline/)).toBeNull();
  });
});

describe("the steps of an order entered here", () => {
  const steps = [
    step("po-received", "done"),
    step("fields-confirmed", "done"),
    step("stock-checked", "current", "PRODUCT_MANAGER"),
    step("pi-sent", "upcoming"),
  ];

  it("come from the workflow's record, and nothing asks the tracker for them", async () => {
    const calls = stubApi();
    stubFlow(() =>
      flowOf(RUNNING.orderNo, {
        steps,
        timeline: [
          entry(
            1,
            "2026-11-05T08:00:00.000Z",
            "step.completed",
            { kind: "user", name: "Mei Tan" },
            "Step done: Fields confirmed",
          ),
        ],
      }),
    );
    const user = userEvent.setup();
    const panel = open(RUNNING);
    expect(within(panel).getByText("Loading the steps")).toBeInTheDocument();
    await waitFor(() => {
      expect(chosen(panel)).toHaveAccessibleName(
        "Step 2 of 9: Stock checked, Now",
      );
    });
    expect(panel).toHaveAccessibleDescription("Waiting on Product manager");
    // It has been at this step since the one before it was finished.
    expect(
      within(within(panel).getByRole("tabpanel")).getByText(
        /^Since 5 Nov 2026, \d+ days/,
      ),
    ).toBeVisible();
    await user.click(stepNamed(panel, /PO received/));
    const details = within(panel).getByRole("tabpanel");
    expect(details).toHaveTextContent(/^PO receivedDoneMei Tan, 5 Nov 2026$/);
    expect(calls.filter((call) => call.includes("/tracker/"))).toEqual([]);
  });

  it("leave the payment to come on credit terms, and wait since the goods were packed", async () => {
    stubApi();
    const packed = "2026-11-06T08:00:00.000Z";
    const afterPacking = (payment: ReturnType<typeof step>) =>
      flowOf(RUNNING.orderNo, {
        prepaymentPercent: "0",
        steps: [
          step("pi-sent", "done"),
          payment,
          { ...step("packed", "done", "WAREHOUSE"), completedAt: packed },
          step("invoiced", "current"),
        ],
      });
    let answer = afterPacking(step("payment-confirmed", "upcoming", "FINANCE"));
    stubFlow(() => answer);
    const client = createQueryClient();
    renderAt(<Panel rows={[RUNNING]} />, "/orders", client);
    const panel = screen.getByRole("dialog");
    expect(
      await within(panel).findByRole("tab", { name: /^Step 4 of 9/ }),
    ).toHaveAccessibleName("Step 4 of 9: Payment received, Later");
    expect(within(panel).getByText(/^Since 6 Nov 2026/)).toBeVisible();

    // Finance confirms the money a day later. Nothing waited for it.
    answer = afterPacking({
      ...step("payment-confirmed", "done", "FINANCE"),
      completedAt: "2026-11-07T08:00:00.000Z",
    });
    await client.invalidateQueries();
    await waitFor(() => {
      expect(stepNamed(panel, /^Step 4 of 9/)).toHaveAccessibleName(
        "Step 4 of 9: Payment received, Done",
      );
    });
    expect(within(panel).getByText(/^Since 6 Nov 2026/)).toBeVisible();
  });

  it("wait at Support's step since the goods were released, and not since the invoice", async () => {
    stubApi();
    const released = "2026-11-08T08:00:00.000Z";
    stubFlow(() =>
      flowOf(RUNNING.orderNo, {
        steps: [
          step("invoiced", "done"),
          step("shipping-documents", "current", "SUPPORT"),
        ],
        timeline: [
          entry(
            1,
            released,
            "task.created",
            { kind: "system", name: "OrderPilot" },
            "Task for Support: Shipping documents",
          ),
        ],
      }),
    );
    const panel = open(RUNNING);
    expect(await within(panel).findByText(/^Since 8 Nov 2026/)).toBeVisible();
    expect(chosen(panel)).toHaveAccessibleName(
      "Step 8 of 9: Customer told, Now",
    );
  });

  it("follow the order when it moves on, until a person picks one", async () => {
    stubApi();
    const user = userEvent.setup();
    let at = 2;
    stubFlow(() =>
      flowOf(RUNNING.orderNo, {
        steps: steps.map((one, index) => ({
          ...one,
          state: index < at ? "done" : index === at ? "current" : "upcoming",
        })),
      }),
    );
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Panel rows={[RUNNING]} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const panel = screen.getByRole("dialog");
    await waitFor(() => {
      expect(chosen(panel)).toHaveAccessibleName(/^Step 2 of 9/);
    });
    at = 3;
    await client.invalidateQueries();
    await waitFor(() => {
      expect(chosen(panel)).toHaveAccessibleName(/^Step 3 of 9/);
    });
    // One that a person picked stays in view, wherever the order goes next.
    await user.click(stepNamed(panel, /PO received/));
    at = 2;
    await client.invalidateQueries();
    await waitFor(() => {
      expect(stepNamed(panel, /^Step 2 of 9/)).toHaveAttribute(
        "aria-current",
        "step",
      );
    });
    expect(chosen(panel)).toHaveAccessibleName(/^Step 1 of 9/);
  });

  it("have no line once the order is cancelled: it says when and why, and links to its steps", async () => {
    stubApi();
    stubFlow(() =>
      flowOf(RUNNING.orderNo, {
        steps,
        cancelled: {
          reason: "The customer chose another model.",
          at: "2026-12-20T03:00:00.000Z",
        },
      }),
    );
    const panel = open({
      ...RUNNING,
      workflowStatus: "Cancelled",
      ownerRole: null,
    });
    expect(
      await within(panel).findByText("Cancelled on 20 Dec 2026"),
    ).toBeVisible();
    expect(
      within(panel).getByText("The customer chose another model."),
    ).toBeVisible();
    expect(within(panel).queryByRole("tab")).toBeNull();
    expect(
      within(panel).getByRole("link", { name: "See its steps" }),
    ).toHaveAttribute("href", `/workflows/orders/${RUNNING.orderNo}`);
  });

  it.each(["forbidden", "missing"] as const)(
    "say where they are kept when the record is %s, and show no fault",
    async (answer) => {
      stubApi();
      stubFlow(() => answer);
      const panel = open(RUNNING);
      expect(
        await within(panel).findByText(/follows only the demo orders for now/),
      ).toBeVisible();
      expect(within(panel).queryByText(/trace-flow/)).toBeNull();
    },
  );

  it("can be asked for again after a fault", async () => {
    stubApi();
    let answer: "broken" | ReturnType<typeof flowOf> = "broken";
    stubFlow(() => answer);
    const user = userEvent.setup();
    const panel = open(RUNNING);
    expect(await within(panel).findByText(/trace-flow/)).toBeVisible();
    answer = flowOf(RUNNING.orderNo, { steps });
    await user.click(within(panel).getByRole("button", { name: "Try again" }));
    expect(
      await within(panel).findByRole("tab", { name: /^Step 2 of 9/ }),
    ).toBeVisible();
  });

  it.each([
    ["draft", "The steps start once this order is submitted."],
    [
      "void",
      "This order was dropped before it was submitted, so it has no steps.",
    ],
  ] as const)(
    "are not asked for on a %s order, which says why it has none",
    (captureState, words) => {
      const calls = stubApi();
      const panel = open({
        ...RUNNING,
        captureState,
        workflowStatus: null,
        ownerRole: null,
      });
      expect(within(panel).getByText(words)).toBeVisible();
      expect(calls).toEqual([]);
    },
  );
});

describe("the foot of the side panel", () => {
  const rows = ["SO-0001", "SO-0002", "SO-0003"].map((orderNo) =>
    makeRow({ orderNo }),
  );
  const button = (name: string) => screen.getByRole("button", { name });

  it("goes through the list, says each order aloud and keeps the keyboard's place", async () => {
    stubApi();
    const user = userEvent.setup();
    const panel = open(...rows);
    expect(within(panel).getByText("1 of 3")).toBeVisible();
    const aloud = must(panel.querySelector(".side-sheet-foot [role='status']"));
    // Opening it says the title and the sentence already: nothing twice.
    expect(aloud).toBeEmptyDOMElement();
    await user.click(button("Next order"));
    expect(within(panel).getByText("2 of 3")).toBeVisible();
    expect(panel).toHaveAccessibleName("SO-0002");
    expect(aloud).toHaveTextContent("SO-0002: 3 days late, waiting on Finance");
    expect(button("Next order")).toHaveFocus();
    await user.click(button("Previous order"));
    expect(within(panel).getByText("1 of 3")).toBeVisible();
  });

  it("does nothing at either end of the list, and does not lose the keyboard's place there", async () => {
    stubApi();
    const user = userEvent.setup();
    const panel = open(...rows.slice(0, 2));
    expect(button("Previous order")).toHaveAttribute("aria-disabled", "true");
    await user.click(button("Previous order"));
    expect(within(panel).getByText("1 of 2")).toBeVisible();
    await user.click(button("Next order"));
    expect(button("Next order")).toHaveAttribute("aria-disabled", "true");
    expect(button("Next order")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(within(panel).getByText("2 of 2")).toBeVisible();
    expect(button("Previous order")).not.toHaveAttribute("aria-disabled");
  });

  it("shows the next order from its own step, not the step picked on the one before", async () => {
    stubApi();
    const user = userEvent.setup();
    const panel = open(must(rows[0]), makeRow({ orderNo: "SO-0003", step: 6 }));
    await user.click(stepNamed(panel, /PO received/));
    await user.click(button("Next order"));
    expect(chosen(panel)).toHaveAccessibleName(/^Step 6 of 9/);
  });

  it("says when the list has moved on without the order, and offers no step from there", () => {
    stubApi();
    renderAt(<Panel rows={rows} listed={false} />, "/orders");
    const panel = screen.getByRole("dialog");
    expect(within(panel).getByText("Not in this list now")).toBeVisible();
    expect(button("Previous order")).toHaveAttribute("aria-disabled", "true");
    expect(button("Next order")).toHaveAttribute("aria-disabled", "true");
    expect(
      within(panel).getByRole("link", { name: "Open order" }),
    ).toBeVisible();
  });

  it("keeps the order in view while the panel slides out", async () => {
    stubApi();
    holdLeavingPanel();
    const user = userEvent.setup();
    const panel = open(...rows);
    await user.keyboard("{Escape}");
    expect(panel).toHaveAttribute("data-state", "closed");
    expect(within(panel).getByText("3 days late")).toBeInTheDocument();
    expect(within(panel).getByText("1 of 3")).toBeInTheDocument();
  });
});
