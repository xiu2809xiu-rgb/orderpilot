import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useToastStore } from "@/components/common/toast";
import { todayInSingapore } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import {
  HIDDEN_PRICE,
  holdBack,
  leadSays,
  loadHomeNamespaces,
  makeTask,
  price,
  renderHome,
  serveHome,
} from "./homeTestKit";

/**
 * The timeline at the top of Home: the task in hand, large, with its one
 * button; the few that follow, one short line each; and what is done, small.
 * Every state is here: loading, empty, failed and refused, the one-click
 * action with its Undo, where focus goes when a task leaves, and the second
 * press of a double click.
 */
const HOUR = 3_600_000;
const inHours = (hours: number) =>
  new Date(Date.now() + hours * HOUR).toISOString();
/**
 * The first moment of the Singapore day two days before this one. Past 48 hours
 * the page counts the days on the calendar, so a plain "49 hours ago" is three
 * days late for the first hour of every day; this is two at any hour.
 */
const TWO_DAYS_AGO = new Date(
  `${todayInSingapore(new Date(Date.now() - 48 * HOUR))}T00:00:00+08:00`,
).toISOString();

// Warehouse receives its tasks with the prices masked (#275).
const PACK = makeTask({
  orderNo: "SO-20261102-0100",
  amount: HIDDEN_PRICE,
  customerName: "Synthetic Harbour Traders",
  dueAt: TWO_DAYS_AGO,
});
const SECOND = makeTask({
  orderNo: "SO-20261102-0101",
  customerName: "Vellamar Network Stores",
  dueAt: inHours(-26),
});
// A sample order's task: something to look at, never work that waits.
const SAMPLE = makeTask({
  orderNo: "SO-0004",
  customerName: "Dunefall General Trading LLC",
  dueAt: "2020-01-01T00:00:00.000Z",
});

/** A number of tasks, each due an hour after the one before it. */
const many = (count: number, first: number, orderNo: (n: number) => string) =>
  Array.from({ length: count }, (_, index) =>
    makeTask({ orderNo: orderNo(first + index), dueAt: inHours(index + 1) }),
  );
const stored = (count: number, first: number) =>
  many(count, first, (n) => `SO-20261102-0${String(n)}`);
const samples = (count: number, first: number) =>
  many(count, first, (n) => `SO-000${String(n)}`);

const timeline = () => screen.getByRole("region", { name: "My timeline" });

/** One of the three groups of the timeline, by its heading. */
function group(name: "Now" | "Next" | "Done today"): HTMLElement {
  const heading = within(timeline()).getByRole("heading", { level: 3, name });
  return must(heading.closest<HTMLElement>(".home-part"));
}

const packed = (order: string) =>
  screen.findByRole("button", { name: `Mark as packed for ${order}` });

/** The task in hand counts as read a moment after it takes its place. */
const readIt = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 650));
  });

beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
  useToastStore.setState({ items: [] });
});

describe("the timeline", () => {
  it("puts the most urgent task in hand, large, with its order, how late it is and its one button", async () => {
    serveHome({ tasks: [SECOND, PACK] });
    const { container } = renderHome("WAREHOUSE");
    const button = await packed("SO-20261102-0100");
    const now = group("Now");
    expect(now).toContainElement(button);
    const sentence = within(now).getByText(
      "Pack the order for Synthetic Harbour Traders",
    );
    expect(sentence).toHaveClass("home-lead");
    expect(within(now).getByText("2 days late")).toBeVisible();
    expect(
      within(now).getByRole("link", { name: "SO-20261102-0100" }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0100");
    // The whole timeline has one thing to press for a task, and one large text.
    expect(container.querySelectorAll("[data-task-action]")).toHaveLength(1);
    expect(container.querySelectorAll(".home-lead")).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lists what follows as short lines, in the order they are due, each the link to its order", async () => {
    serveHome({ tasks: [SECOND, ...stored(2, 200), PACK] });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0100");
    const lines = within(group("Next")).getAllByRole("listitem");
    expect(
      lines.map((line) => within(line).getByRole("link").dataset.order),
    ).toEqual(["SO-20261102-0101", "SO-20261102-0200", "SO-20261102-0201"]);
    const first = must(lines[0]);
    expect(
      within(first).getByRole("link", {
        name: "Pack the order for Vellamar Network Stores",
      }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0101");
    // What, when and which: the order of the facts of the task in hand.
    expect(first.textContent).toBe(
      "Pack the order for Vellamar Network Stores26 h lateSO-20261102-0101",
    );
    // Nothing is done from a line: the button is the task in hand's alone.
    expect(within(group("Next")).queryAllByRole("button")).toHaveLength(0);
  });

  it("says that a task is late in red once, where the eye should go, and in plain words on the lines", async () => {
    serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0100");
    expect(within(group("Now")).getByText("2 days late")).toHaveClass(
      "text-destructive",
    );
    expect(within(group("Next")).getByText("26 h late")).not.toHaveClass(
      "text-destructive",
    );
  });

  it("has no Next when one task waits, and still says what is done", async () => {
    serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0100");
    expect(screen.queryByRole("heading", { name: "Next" })).toBeNull();
    expect(within(group("Done today")).getByText("Nothing yet.")).toBeVisible();
  });
});

describe("the way to the rest of the tasks", () => {
  it("lists four and links to the whole list, with the number the menu has, when there are more", async () => {
    serveHome({ tasks: [...stored(11, 500), SAMPLE] });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0500");
    const next = group("Next");
    expect(next.querySelectorAll("[data-task-id]")).toHaveLength(4);
    expect(
      within(next).getByRole("link", { name: "All 11 tasks" }),
    ).toHaveAttribute("href", "/workflows");
  });

  it("has no such link when the page shows every task there is", async () => {
    serveHome({ tasks: stored(5, 600) });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0600");
    expect(group("Next").querySelectorAll("[data-task-id]")).toHaveLength(4);
    expect(screen.queryByRole("link", { name: /^All \d/ })).toBeNull();
  });

  it("counts the samples when they are all that the page leaves out", async () => {
    serveHome({ tasks: [...samples(6, 1), ...stored(2, 700)] });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0700");
    expect(
      within(group("Next")).getByRole("link", { name: "All 6 sample tasks" }),
    ).toHaveAttribute("href", "/workflows");
  });
});

describe("the samples", () => {
  it("come after the work however late they are, and each one says it is a sample (#703)", async () => {
    serveHome({ tasks: [SAMPLE, PACK] });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0100");
    expect(within(group("Now")).queryByText("Sample")).toBeNull();
    const [line, ...others] = within(group("Next")).getAllByRole("listitem");
    expect(others).toHaveLength(0);
    expect(line).toHaveTextContent("SO-0004 · Sample");
  });

  it("say so in the task in hand too, when nothing else waits", async () => {
    serveHome({ tasks: [SAMPLE] });
    renderHome("WAREHOUSE");
    await packed("SO-0004");
    expect(within(group("Now")).getByText("Sample")).toBeVisible();
  });
});

describe("the states of the timeline", () => {
  // Either answer alone would put a line where another one belongs, and the
  // page would move under the person's hand when the second one came.
  it.each(["stored", "sample"] as const)(
    "shows no task until both lists have answered (the %s one is late)",
    async (late) => {
      serveHome({ tasks: [PACK, SAMPLE] });
      const letGo = holdBack(late);
      renderHome("WAREHOUSE");
      await screen.findByText("106 sample orders");
      expect(within(group("Now")).getByRole("status")).toHaveTextContent(
        "Loading",
      );
      expect(document.querySelectorAll("[data-task-id]")).toHaveLength(0);
      letGo();
      await packed("SO-20261102-0100");
      expect(within(timeline()).queryByRole("status")).toBeNull();
    },
  );

  it("has its own shape while the tasks load, and says once that it is loading", async () => {
    server.use(
      http.get("*/api/v1/*", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderHome("WAREHOUSE");
    await screen.findByRole("region", { name: "My timeline" });
    expect(within(timeline()).getAllByRole("status")).toHaveLength(1);
    expect(within(group("Now")).getByRole("status")).toHaveTextContent(
      "Loading",
    );
    expect(timeline().querySelectorAll(".home-line")).toHaveLength(4);
    expect(within(timeline()).queryAllByRole("button")).toHaveLength(0);
    // The task needs one line or four, so nobody knows yet where the parts
    // under it will stand: their names come with what they hold.
    expect(
      within(timeline())
        .getAllByRole("heading", { level: 3 })
        .map((name) => name.textContent),
    ).toEqual(["Now"]);
    expect(within(timeline()).queryByText("Nothing yet.")).toBeNull();
  });

  it("names every part once the tasks are there", async () => {
    serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    await packed("SO-20261102-0100");
    expect(
      within(timeline())
        .getAllByRole("heading", { level: 3 })
        .map((name) => name.textContent),
    ).toEqual(["Now", "Next", "Done today"]);
  });

  it("says that nothing needs the person when nothing waits", async () => {
    serveHome({ tasks: [] });
    const { container } = renderHome("WAREHOUSE");
    expect(
      await within(timeline()).findByText("Nothing needs you right now"),
    ).toHaveClass("home-lead");
    expect(
      screen.getByText("New tasks appear here by themselves."),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Next" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the error with its trace id and a retry where the task would be, and keeps the rest of the page", async () => {
    // The samples do load: they must not stand in for the work that did not.
    const served = serveHome({ tasksStatus: 500 });
    renderHome("SUPPORT");
    const alert = await within(timeline()).findByRole("alert");
    expect(group("Now")).toContainElement(alert);
    expect(alert).toHaveTextContent("trace-home-1");
    expect(screen.queryByRole("heading", { name: "Next" })).toBeNull();
    expect(group("Done today")).toBeVisible();
    expect(screen.getByRole("link", { name: "Upload a PO" })).toBeVisible();
    const before = served.calls.length;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(served.calls.length).toBeGreaterThan(before);
    });
  });

  it("does not list samples under an error of the work", async () => {
    serveHome({ tasks: [] });
    server.use(
      http.get("*/api/v1/workflows/tasks", ({ request }) =>
        new URL(request.url).searchParams.get("source") === "sample"
          ? HttpResponse.json({
              data: samples(3, 1),
              meta: { page: 1, pageSize: 50, total: 3, samples: 3, mock: true },
            })
          : HttpResponse.json(
              {
                error: {
                  code: "INTERNAL_ERROR",
                  message: "x",
                  details: [],
                  traceId: "t-1",
                },
              },
              { status: 500 },
            ),
      ),
    );
    renderHome("WAREHOUSE");
    await within(timeline()).findByRole("alert");
    expect(document.querySelectorAll("[data-task-id]")).toHaveLength(0);
  });

  it("says that the role may not read the tasks when the server refuses", async () => {
    serveHome({ tasksStatus: 403 });
    renderHome("WAREHOUSE");
    expect(
      await within(timeline()).findByRole("heading", {
        name: "You do not have access to this",
      }),
    ).toBeVisible();
  });

  it("waits for nothing, and asks for nothing, when the session may not do tasks", async () => {
    const served = serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE", { permissions: ["orders.read"] });
    expect(
      await within(timeline()).findByText("Nothing needs you right now"),
    ).toBeVisible();
    expect(within(timeline()).queryByRole("status")).toBeNull();
    expect(served.calls.some((call) => call.endsWith("/workflows/tasks"))).toBe(
      false,
    );
  });
});

describe("a task done from the timeline", () => {
  it("cannot be pressed again while the server records it", async () => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      letGo = done;
    });
    serveHome({ tasks: [PACK, SECOND] });
    let calls = 0;
    server.use(
      http.post("*/api/v1/workflows/tasks/:id/complete", async () => {
        calls += 1;
        await held;
      }),
    );
    renderHome("WAREHOUSE");
    const button = await packed("SO-20261102-0100");
    const seen = watchProgress(`[data-task-id="${PACK.id}"]`);
    fireEvent.click(button);
    await waitFor(() => {
      expect(button).toHaveAttribute("aria-busy", "true");
    });
    fireEvent.click(button);
    letGo();
    expect(await packed("SO-20261102-0101")).toBeEnabled();
    expect(calls).toBe(1);
    // The ring stands until the next task has taken the place of this one.
    expect(seen).toEqual(["at rest", "working", "gone"]);
  });

  it("leaves in one click: the next one takes its place, Done today says so and Undo is offered", async () => {
    const served = serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    fireEvent.click(await packed("SO-20261102-0100"));
    await waitFor(() => {
      expect(served.done).toEqual([PACK.id]);
    });
    await packed("SO-20261102-0101");
    expect(
      within(group("Now")).getByText(
        "Pack the order for Vellamar Network Stores",
      ),
    ).toBeVisible();
    expect(
      within(group("Done today")).getByRole("link", {
        name: /^Marked SO-20261102-0100 as packed at \d\d:\d\d$/,
      }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0100");
    const toast = useToastStore.getState().items.at(-1);
    expect(toast?.message).toBe("Marked SO-20261102-0100 as packed");
    expect(toast?.undo).toBeTypeOf("function");
  });

  it("comes back in hand on Undo, with focus on its button and no line left in Done today", async () => {
    const user = userEvent.setup();
    const served = serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    await user.click(await packed("SO-20261102-0100"));
    await packed("SO-20261102-0101");
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(served.calls).toContain(`POST undo ${PACK.id}`);
    });
    await waitFor(async () => {
      expect(await packed("SO-20261102-0100")).toHaveFocus();
    });
    expect(within(group("Done today")).getByText("Nothing yet.")).toBeVisible();
  });

  it("gives focus to the button of the task that takes its place", async () => {
    const user = userEvent.setup();
    serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    await user.click(await packed("SO-20261102-0100"));
    // Found again inside the wait: the refetch can draw the button anew, so the
    // one found before it is not always the one that ends up focused.
    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "Mark as packed for SO-20261102-0101",
        }),
      ).toHaveFocus();
    });
  });

  it("gives focus to the sentence when the last one leaves", async () => {
    const user = userEvent.setup();
    serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE");
    await user.click(await packed("SO-20261102-0100"));
    const empty = await within(timeline()).findByText(
      "Nothing needs you right now",
    );
    await waitFor(() => {
      expect(empty).toHaveFocus();
    });
  });

  // The next task's button appears under the same finger, so without a guard
  // the second press of a double click would do a task nobody has read.
  it("does not take the next task with it on a double click", async () => {
    const served = serveHome({ tasks: [PACK, SECOND] });
    renderHome("WAREHOUSE");
    fireEvent.click(await packed("SO-20261102-0100"));
    fireEvent.click(await packed("SO-20261102-0101"));
    await readIt();
    expect(served.done).toEqual([PACK.id]);
    // A moment later the same button does its task.
    fireEvent.click(await packed("SO-20261102-0101"));
    await waitFor(() => {
      expect(served.done).toEqual([PACK.id, SECOND.id]);
    });
  });

  // The next task's button may be a link, which would take the person off the page.
  it("does not open the next task's page on a double click either", async () => {
    const sent = makeTask({
      kind: "SEND_PI",
      assigneeRole: "SUPPORT",
      orderNo: "SO-20261102-0110",
      dueAt: inHours(-49),
    });
    const served = serveHome({
      tasks: [
        sent,
        makeTask({
          kind: "REVIEW_FIELDS",
          assigneeRole: "SUPPORT",
          orderNo: "SO-20261102-0111",
          dueAt: inHours(-26),
        }),
      ],
    });
    renderHome("SUPPORT");
    const next = () =>
      screen.findByRole("link", { name: "Open order for SO-20261102-0111" });
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Mark PI as sent for SO-20261102-0110",
      }),
    );
    // False says that the press was cancelled, so the browser does not follow the link by itself.
    expect(fireEvent.click(await next())).toBe(false);
    await readIt();
    expect(served.done).toEqual([sent.id]);
    // Home is still there, and a moment later the same press opens the order.
    fireEvent.click(await next());
    await waitFor(() => {
      expect(
        screen.queryByRole("region", { name: "My timeline" }),
      ).not.toBeInTheDocument();
    });
  });

  it("can be done at once when the page opens: nothing has been replaced yet", async () => {
    const served = serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE");
    fireEvent.click(await packed("SO-20261102-0100"));
    await waitFor(() => {
      expect(served.done).toEqual([PACK.id]);
    });
  });
});

describe("a task that a person decides on its own page", () => {
  // The approver decides on the stock, the cover and the amount, and says why,
  // so an SPR is never approved from Home.
  it("opens an SPR on its page, and never approves it in one click", async () => {
    const served = serveHome({
      tasks: [
        makeTask({
          kind: "APPROVE_SPR",
          assigneeRole: "APPROVER",
          orderNo: "SO-20261102-0200",
          ref: { recordNo: "SPR-20261102-0001", navisionNo: null },
        }),
      ],
    });
    renderHome("APPROVER");
    expect(
      await screen.findByRole("link", { name: "Review for SO-20261102-0200" }),
    ).toHaveAttribute("href", "/workflows/sprs/SPR-20261102-0001");
    expect(
      within(group("Now")).getByText(leadSays("Approve SPR-20261102-0001")),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
    expect(served.calls.some((call) => call.includes("approve"))).toBe(false);
  });

  it("leads a line of an SPR to approve to the SPR, and a line of any other task to its order", async () => {
    serveHome({
      tasks: [
        makeTask({
          kind: "APPROVE_SPR",
          assigneeRole: "APPROVER",
          orderNo: "SO-20261102-0202",
          ref: { recordNo: "SPR-20261102-0002", navisionNo: null },
          dueAt: inHours(3),
        }),
        makeTask({
          kind: "RAISE_SPR",
          assigneeRole: "APPROVER",
          orderNo: "SO-20261102-0203",
          ref: { recordNo: "SPR-20261102-0003", navisionNo: null },
          dueAt: inHours(4),
        }),
        makeTask({ orderNo: "SO-20261102-0204", dueAt: inHours(2) }),
      ],
    });
    renderHome("APPROVER");
    expect(
      await screen.findByRole("link", { name: "Approve SPR-20261102-0002" }),
    ).toHaveAttribute("href", "/workflows/sprs/SPR-20261102-0002");
    const raise = screen.getByRole("link", {
      name: "Raise the SPR for SO-20261102-0203",
    });
    expect(raise).toHaveAttribute("href", "/orders/SO-20261102-0203");
    // The sentence names the order, so its number is not said a second time.
    expect(must(raise.closest("li")).textContent).toBe(
      "Raise the SPR for SO-20261102-0203Due in 4 h",
    );
  });

  it("leads a line of a task that has an SPR and no order to the SPR", async () => {
    const task = makeTask({
      kind: "RAISE_SPR",
      assigneeRole: "PRODUCT_MANAGER",
      orderNo: null,
      ref: { recordNo: "SPR-20261102-0009", navisionNo: null },
      dueAt: inHours(4),
    });
    serveHome({ tasks: [PACK, task] });
    renderHome("PRODUCT_MANAGER");
    await packed("SO-20261102-0100");
    const [line] = within(group("Next")).getAllByRole("listitem");
    expect(within(must(line)).getByRole("link")).toHaveAttribute(
      "href",
      "/workflows/sprs/SPR-20261102-0009",
    );
  });

  it.each(["RAISE_SPR", "PLACE_VENDOR_PO"] as const)(
    "opens the SPR for a %s task that names no order, and offers no finish",
    async (kind) => {
      serveHome({
        tasks: [
          makeTask({
            kind,
            assigneeRole: "PRODUCT_MANAGER",
            orderNo: null,
            ref: { recordNo: "SPR-20261102-0010", navisionNo: null },
          }),
        ],
      });
      renderHome("PRODUCT_MANAGER");
      expect(
        await screen.findByRole("link", { name: / for SPR-20261102-0010$/ }),
      ).toHaveAttribute("href", "/workflows/sprs/SPR-20261102-0010");
      expect(within(group("Now")).queryByRole("button")).toBeNull();
    },
  );

  it("opens the order when the SPR has no number yet", async () => {
    serveHome({
      tasks: [
        makeTask({
          kind: "APPROVE_SPR",
          assigneeRole: "APPROVER",
          orderNo: "SO-20261102-0201",
          ref: null,
        }),
      ],
    });
    renderHome("APPROVER");
    expect(
      await screen.findByRole("link", { name: "Review for SO-20261102-0201" }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0201");
  });

  // The money a person confirms must be there whole, never cut off at an edge.
  it("shows a payment's part and its whole, and opens its form instead of confirming it", async () => {
    const user = userEvent.setup();
    const served = serveHome({
      tasks: [
        makeTask({
          kind: "CONFIRM_PAYMENT",
          assigneeRole: "FINANCE",
          orderNo: "SO-20261102-0300",
          amount: price("10607.54"),
          expectedPayment: {
            paymentType: "prepayment",
            amount: price("5303.77"),
            currencyCode: "USD",
          },
        }),
      ],
    });
    renderHome("FINANCE");
    const link = await screen.findByRole("link", {
      name: "Enter payment details for SO-20261102-0300",
    });
    expect(link).toHaveAttribute("href", "/workflows/orders/SO-20261102-0300");
    expect(group("Now")).toHaveTextContent("Due USD 5,303.77 of USD 10,607.54");
    await user.click(link);
    expect(served.calls).not.toContain("POST payment SO-20261102-0300");
  });
});

describe("a finger on the timeline", () => {
  it("has 44 px to press on the button of the task in hand", async () => {
    serveHome({ tasks: [PACK] });
    renderHome("WAREHOUSE");
    expect((await packed("SO-20261102-0100")).className).toContain(
      "pointer-coarse:min-h-11",
    );
  });
});
