import { act, screen, waitFor, within } from "@testing-library/react";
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
import { useToastStore } from "@/components/common/toast";
import { useSessionStore } from "@/stores/session";
import { sessionFor, sessionWithout } from "@/test/fixtures";
import { watchProgress } from "@/test/watchProgress";
import { loadNamespaces, stubApi, taskOn } from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import { renderWithToasts } from "./orderPageTestKit";

/**
 * The order page's own button and the notices that stand in for a review. The
 * words are Home's words for the same task, from the same keys.
 */
const ORDER = "SO-0001";
const STEPS = `/workflows/orders/${ORDER}`;

const open = (query = "") =>
  renderWithToasts(<OrderPage orderNo={ORDER} />, `/orders/${ORDER}${query}`);

beforeAll(async () => {
  await loadNamespaces();
  // The tip of a task button is a lazy chunk: load it before the first test.
  await import("@/app/shell/HintTipBody");
}, 60_000);

beforeEach(() => {
  localStorage.clear();
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Every address the page links to. */
function hrefs(): string[] {
  return screen
    .queryAllByRole("link")
    .map((anchor) => anchor.getAttribute("href") ?? "");
}

describe("the task that confirms the fields read from a PO", () => {
  const review = { tasks: [taskOn(ORDER, "REVIEW_FIELDS")] };

  it("says why its fields cannot be confirmed, and offers no Review of the steps page", async () => {
    stubApi(review);
    open();
    expect(
      await screen.findByText(
        "A document of this order waits for a person to confirm its fields. The documents of a sample order were never uploaded, so their fields cannot be confirmed.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("link", { name: "Review" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
    // The steps page has no control for it, so it is not the way to review.
    expect(hrefs()).not.toContain(STEPS);
  });

  it("keeps the task's due time beside the notice, as Home's row shows it", async () => {
    const task = taskOn(ORDER, "REVIEW_FIELDS");
    stubApi({ tasks: [task] });
    const { container } = open();
    await screen.findByText(/a sample order were never uploaded/);
    expect(screen.getByText("Your task")).toBeVisible();
    const due = container.querySelector("time");
    expect(due?.getAttribute("dateTime")).toBe(
      new Date(task.dueAt).toISOString(),
    );
    expect(due).toHaveTextContent(/late/);
  });

  it("points a demo session to the labelled review on a sample", async () => {
    stubApi(review);
    open();
    const sample = await screen.findByRole("link", {
      name: "See the review on a sample",
    });
    expect(sample).toHaveAttribute("href", "/upload");
  });

  it("offers no sample to a session that is not a demo", async () => {
    vi.stubEnv("DEV", false);
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), demo: false },
    });
    stubApi(review);
    open();
    await screen.findByText(/a sample order were never uploaded/);
    expect(
      screen.queryByRole("link", { name: "See the review on a sample" }),
    ).toBeNull();
  });

  it("gives the same reason on the Documents tab, and does not send the person to the steps page for it", async () => {
    stubApi({ ...review, toConfirm: [ORDER] });
    open("?tab=documents");
    const banner = (
      await screen.findByText(
        "A document of this order waits for a person to confirm its fields",
      )
    ).closest("[role='alert'], [data-slot='alert']");
    if (!(banner instanceof HTMLElement)) throw new Error("No banner");
    expect(
      within(banner).getByText(/a sample order were never uploaded/),
    ).toBeVisible();
    expect(hrefs()).not.toContain(STEPS);
    expect(screen.queryByRole("link", { name: /steps/i })).toBeNull();
    expect(
      within(banner).getByRole("link", { name: "See the review on a sample" }),
    ).toHaveAttribute("href", "/upload");
  });
});

describe("the Documents tab banner outside a demo session", () => {
  it("offers no sample review, and still sends no one to the steps page", async () => {
    vi.stubEnv("DEV", false);
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), demo: false },
    });
    stubApi({ toConfirm: [ORDER] });
    open("?tab=documents");
    await screen.findByText(
      "A document of this order waits for a person to confirm its fields",
    );
    expect(
      screen.queryByRole("link", { name: "See the review on a sample" }),
    ).toBeNull();
    expect(hrefs()).not.toContain(STEPS);
  });
});

describe("the sample review for a role that may not upload", () => {
  // /upload tells such a role to sign in as Support, so the link is not
  // offered to it: the same test as the other entries to /upload.
  it("says the words on the Documents tab to a demo session as Warehouse, with no link", async () => {
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("WAREHOUSE"), demo: true },
    });
    stubApi({ toConfirm: [ORDER] });
    open("?tab=documents");
    expect(
      await screen.findByText(
        "A document of this order waits for a person to confirm its fields",
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "See the review on a sample" }),
    ).toBeNull();
  });

  it("still offers the link to a demo session as Support on the Documents tab", async () => {
    stubApi({ toConfirm: [ORDER] });
    open("?tab=documents");
    expect(
      await screen.findByRole("link", { name: "See the review on a sample" }),
    ).toHaveAttribute("href", "/upload");
  });
});

describe("the same words as Home for the same task", () => {
  const NOTHING = "Records that this is done. OrderPilot sends nothing.";
  const CASES = [
    ["REQUEST_PO_REVISION", "Mark as asked", NOTHING],
    ["SEND_PI", "Mark PI as sent", NOTHING],
    ["PLACE_VENDOR_PO", "Mark as placed", NOTHING],
    ["PACK_ORDER", "Mark as packed", NOTHING],
    ["RECOUNT_CARTONS", "Mark as counted", NOTHING],
    ["ADD_SHIPPING_DOCUMENTS", "Mark documents as added", NOTHING],
    [
      "RAISE_SPR",
      "Raise",
      "Raises the SPR for approval. OrderPilot buys nothing.",
    ],
  ] as const;

  it.each(CASES)(
    "%s is the button %s, with its line that it only records",
    async (kind, name, line) => {
      stubApi({ tasks: [taskOn(ORDER, kind)] });
      open();
      const button = await screen.findByRole("button", { name });
      expect(button).toHaveAccessibleDescription(line);
      // The old short words are gone.
      for (const old of ["Mark sent", "Mark packed", "Mark added"]) {
        expect(screen.queryByRole("button", { name: old })).toBeNull();
      }
    },
  );

  it("opens the form that asks for the amount, the reference and the date for a payment, and says so", async () => {
    stubApi({ tasks: [taskOn(ORDER, "CONFIRM_PAYMENT")] });
    open();
    const link = await screen.findByRole("link", {
      name: "Enter payment details",
    });
    expect(link).toHaveAttribute("href", STEPS);
    expect(link).toHaveAccessibleDescription(
      "Opens the form for the amount, the bank reference and the date.",
    );
    expect(screen.queryByRole("link", { name: "Confirm" })).toBeNull();
  });

  it("opens the steps page for the stock check, where the product manager answers it", async () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("PRODUCT_MANAGER"),
    });
    stubApi({ tasks: [taskOn(ORDER, "CHECK_STOCK")] });
    open();
    const link = await screen.findByRole("link", { name: "Check stock" });
    expect(link).toHaveAttribute("href", STEPS);
  });

  it("sends no request to confirm a payment from the page's button", async () => {
    const user = userEvent.setup();
    const calls = stubApi({ tasks: [taskOn(ORDER, "CONFIRM_PAYMENT")] });
    open();
    await user.click(
      await screen.findByRole("link", { name: "Enter payment details" }),
    );
    expect(calls.some((call) => call.startsWith("POST "))).toBe(false);
  });
});

describe("the task to ask for a revised PO", () => {
  const asked = { tasks: [taskOn(ORDER, "REQUEST_PO_REVISION")] };
  /** The page's filled buttons, whatever they are drawn as. */
  const filled = () =>
    [...document.querySelectorAll('[data-variant="default"]')].map(
      (one) => one.textContent,
    );

  it("has the message as its one filled button, and Mark as asked beside it for a request made in another way", async () => {
    stubApi(asked);
    open();
    const link = await screen.findByRole("link", {
      name: "Ask for a revised PO",
    });
    expect(link).toHaveAttribute(
      "href",
      `/orders/${ORDER}?tab=messages&ask=revised-po`,
    );
    expect(link).toHaveAccessibleDescription(
      "Opens a message to the customer. You read it before you send it.",
    );
    // A link that looks like a button, not a link inside one.
    expect(link.closest("button")).toBeNull();
    expect(screen.getByRole("button", { name: "Mark as asked" })).toBeVisible();
    expect(filled()).toEqual(["Ask for a revised PO"]);
  });

  it("finds the task behind fifty others of the same person", async () => {
    const others = Array.from({ length: 50 }, () =>
      taskOn("SO-0002", "REQUEST_PO_REVISION"),
    );
    stubApi({ tasks: [...others, ...asked.tasks] });
    open();
    expect(
      await screen.findByRole("link", { name: "Ask for a revised PO" }),
    ).toBeVisible();
  });

  it("leaves only Mark as asked to who may not write a message", async () => {
    useSessionStore.setState({
      status: "active",
      session: sessionWithout("SUPPORT", "drafts.edit"),
    });
    stubApi(asked);
    open();
    expect(
      await screen.findByRole("button", { name: "Mark as asked" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Ask for a revised PO" }),
    ).toBeNull();
    expect(filled()).toEqual(["Mark as asked"]);
  });

  it("is offered for no other task", async () => {
    stubApi({ tasks: [taskOn(ORDER, "SEND_PI")] });
    open();
    await screen.findByRole("button", { name: "Mark PI as sent" });
    expect(
      screen.queryByRole("link", { name: "Ask for a revised PO" }),
    ).toBeNull();
  });
});

describe("the toast after an act made on the order's own page", () => {
  /** The order API of the kit, and a task that completes when asked to. */
  function stubWithCompletion(kind: string) {
    stubApi({ tasks: [taskOn(ORDER, kind)] });
    const rest = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : input.toString();
        if (url.includes("/complete") || url.includes("/undo")) {
          return Promise.resolve(
            new Response(JSON.stringify({ data: {} }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }
        return rest(input, init);
      }),
    );
  }

  it("has Undo, and no Open order for the page the person is on", async () => {
    const user = userEvent.setup();
    useToastStore.setState({ items: [] });
    stubWithCompletion("SEND_PI");
    open();
    const mark = await screen.findByRole("button", { name: "Mark PI as sent" });
    const states = watchProgress(mark);
    await user.click(mark);
    await waitFor(() => {
      expect(useToastStore.getState().items).toHaveLength(1);
    });
    expect(states.slice(0, 2)).toEqual(["at rest", "working"]);
    expect(states).not.toContain("done");
    const toast = useToastStore.getState().items[0];
    expect(toast?.message).toBe("Marked the PI for SO-0001 as sent");
    expect(toast?.undo).toBeTypeOf("function");
    expect(toast?.action).toBeUndefined();
    expect(await screen.findByRole("button", { name: "Undo" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Open order" })).toBeNull();
  });
});

describe("the tip of the page's task button", () => {
  const NOTHING = "Records that this is done. OrderPilot sends nothing.";

  it("shows the line on hover and on focus, and Escape puts it away", async () => {
    const user = userEvent.setup();
    stubApi({ tasks: [taskOn(ORDER, "SEND_PI")] });
    open();
    const button = await screen.findByRole("button", {
      name: "Mark PI as sent",
    });
    await user.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(NOTHING);
    await user.unhover(button);
    await waitFor(() => {
      expect(screen.queryByRole("tooltip")).toBeNull();
    });
    act(() => {
      button.focus();
    });
    expect(await screen.findByRole("tooltip")).toHaveTextContent(NOTHING);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    // A screen reader still hears the line as the description, and once.
    expect(button).toHaveAccessibleDescription(NOTHING);
  });

  it("shows what the payment link opens on hover, as it describes it", async () => {
    const user = userEvent.setup();
    stubApi({ tasks: [taskOn(ORDER, "CONFIRM_PAYMENT")] });
    open();
    await user.hover(
      await screen.findByRole("link", { name: "Enter payment details" }),
    );
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Opens the form for the amount, the bank reference and the date.",
    );
  });
});
