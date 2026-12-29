import { act, screen, waitFor } from "@testing-library/react";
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
import { errorBody, sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import {
  loadNamespaces,
  nth,
  renderAt,
  SPECS,
  stubApi,
  taskOn,
} from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import { flowOf, stubFlow } from "./orderPageTestKit";

// What stands above the rest of the page would push it down if it came later:
// the steps, the latest act and the person's own task. The page waits for them
// with one placeholder, and only the first time.

const ORDER = "SO-0001";

const THE_ORDER = /\/v1\/orders\/SO-0001$/;
const TRACKER = /\/tracker\/orders\/SO-0001$/;
const STEPS = /\/tracker\/flow$/;
const LATEST_ACT = /\/workflows\/orders\/SO-0001\/flow$/;
const TASKS = /\/workflows\/tasks$/;
const TO_CONFIRM = /\/tracker\/orders$/;

const PARTS = [
  ["the order", THE_ORDER],
  ["what the tracker says of it", TRACKER],
  ["its steps", STEPS],
  ["its latest act", LATEST_ACT],
  ["the person's own task", TASKS],
] as const;

const pathOf = (input: RequestInfo | URL) =>
  new URL(
    input instanceof Request ? input.url : String(input),
    "http://localhost",
  ).pathname;

/** Holds the answers of one address back until the test lets them go. */
function hold(address: RegExp): () => void {
  const { promise, release } = held();
  const answer = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (address.test(pathOf(input))) await promise;
      return answer(input, init);
    }),
  );
  return release;
}

/** Refuses what is asked of these addresses, until the test lets them be read. */
function refuse(
  addresses: readonly RegExp[],
  status: number,
  body: unknown = null,
): () => void {
  const answer = globalThis.fetch;
  let refused = true;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      refused && addresses.some((address) => address.test(pathOf(input)))
        ? Promise.resolve(Response.json(body, { status }))
        : answer(input, init),
    ),
  );
  return () => {
    refused = false;
  };
}

const open = (page = <OrderPage orderNo={ORDER} />, query = "") => {
  const client = createQueryClient();
  renderAt(page, `/orders/${ORDER}${query}`, client);
  return client;
};
const placeholder = () => document.querySelector(".od-order[aria-busy]");
const title = () => screen.queryByRole("heading", { level: 1, name: ORDER });
const isThere = () =>
  waitFor(() => {
    expect(title()).toBeVisible();
  });
/** What the Documents tab says of a document that nobody has confirmed. */
const WAITS =
  "A document of this order waits for a person to confirm its fields";
/** Until so many questions are left without an answer. */
const stillAsks = (client: ReturnType<typeof open>, questions: number) =>
  waitFor(() => {
    expect(client.isFetching()).toBe(questions);
  });

beforeAll(loadNamespaces);

beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
  stubApi();
  stubFlow(() => flowOf(ORDER));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the order page's one wait", () => {
  it.each(PARTS)("lasts until %s is there", async (_, address) => {
    const letGo = hold(address);
    const client = open();
    const first = placeholder();
    expect(first).not.toBeNull();
    await stillAsks(client, 1);
    expect(placeholder()).toBe(first);
    expect(title()).toBeNull();
    letGo();
    await isThere();
    expect(placeholder()).toBeNull();
  });

  it.each([
    ["the order", "its latest act", THE_ORDER, LATEST_ACT],
    ["what the tracker says of it", "its steps", TRACKER, STEPS],
  ])(
    "goes on though %s came after all else but %s",
    async (_, __, late, last) => {
      const letLast = hold(last);
      const letLate = hold(late);
      const client = open();
      const first = placeholder();
      await waitFor(() => {
        const answered = client
          .getQueryCache()
          .findAll({ predicate: ({ state }) => state.status === "success" });
        expect(answered.length).toBeGreaterThan(1);
        expect(client.isFetching()).toBeLessThan(3);
      });
      letLate();
      await stillAsks(client, 1);
      expect(placeholder()).toBe(first);
      letLast();
      await isThere();
    },
  );

  it("is over for a role that holds no tasks and is asked for none", async () => {
    const session = sessionFor("MANAGEMENT");
    expect(session.permissions).not.toContain("tasks.complete");
    useSessionStore.setState({ status: "active", session });
    const calls = stubApi();
    stubFlow(() => flowOf(ORDER));
    const client = open();
    await isThere();
    await stillAsks(client, 0);
    // The server would refuse it, and every refusal is written down.
    expect(calls.filter((call) => call.includes("/workflows/tasks"))).toEqual(
      [],
    );
  });

  it("does not last until the tracker's steps are there for an order entered here", async () => {
    stubApi({
      specs: [
        {
          ...nth(SPECS, 0),
          entered: "submitted",
          workflowLabel: "Waiting for payment",
          workflowOwner: "FINANCE",
        },
      ],
    });
    stubFlow(() => flowOf(ORDER));
    hold(STEPS);
    const client = open();
    await isThere();
    expect(client.isFetching()).toBe(1);
  });

  it("does not last until an order that nobody knows has said its latest act", async () => {
    refuse([THE_ORDER, TRACKER], 404, errorBody("NOT_FOUND"));
    hold(LATEST_ACT);
    const client = open();
    expect(await screen.findByText("That order was not found")).toBeVisible();
    expect(client.isFetching()).toBe(1);
  });

  it("is not made longer by a part that has failed and is asked again", async () => {
    const answer = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
        /\/tracker\/flow$|\/workflows\/tasks$/.test(pathOf(input))
          ? Promise.resolve(new Response(null, { status: 503 }))
          : answer(input, init),
      ),
    );
    const client = open();
    await isThere();
    // Both are between two tries.
    expect(client.isFetching()).toBe(2);
  });

  it("lasts as long for an order that only the tracker knows", async () => {
    refuse([THE_ORDER], 404, errorBody("NOT_FOUND"));
    const letGo = hold(LATEST_ACT);
    const client = open();
    const first = placeholder();
    await stillAsks(client, 1);
    expect(placeholder()).toBe(first);
    letGo();
    await isThere();
  });

  it("is over for a sample order that the tracker does not know: it has facts of its own", async () => {
    refuse([TRACKER], 404, errorBody("NOT_FOUND"));
    open();
    await isThere();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("gives way at once to an order that cannot be read, though its latest act is on its way", async () => {
    refuse([THE_ORDER], 400);
    hold(LATEST_ACT);
    const client = open();
    expect(
      await screen.findByRole("button", { name: "Try again" }),
    ).toBeVisible();
    expect(client.isFetching()).toBe(1);
  });

  it("ends for an order that is not this person's to see, with nothing to try again", async () => {
    refuse([THE_ORDER], 403, errorBody("FORBIDDEN"));
    open();
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("is made again for the next try, which asks for all that failed", async () => {
    const user = userEvent.setup();
    stubApi({ tasks: [taskOn(ORDER, "SEND_PI")], toConfirm: [ORDER] });
    stubFlow(() => flowOf(ORDER));
    const allow = refuse(
      [THE_ORDER, TRACKER, STEPS, LATEST_ACT, TASKS, TO_CONFIRM],
      400,
    );
    const client = open(undefined, "?tab=documents");
    const again = await screen.findByRole("button", { name: "Try again" });
    await stillAsks(client, 0);
    allow();
    const letGo = hold(LATEST_ACT);
    await user.click(again);
    await waitFor(() => {
      const [order] = client.getQueryCache().findAll({
        predicate: ({ queryKey }) =>
          String(queryKey[0]).endsWith(`/v1/orders/${ORDER}`),
      });
      expect(order?.state.status).toBe("success");
      expect(client.isFetching()).toBe(1);
    });
    expect(placeholder()).not.toBeNull();
    expect(title()).toBeNull();
    letGo();
    await isThere();
    expect(
      screen.getByRole("list", { name: "Sales order journey" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Mark PI as sent" }),
    ).toBeVisible();
    expect(screen.getByText(WAITS)).toBeVisible();
  });

  it("ends without the person's tasks when they cannot be read, and does not say that there is none", async () => {
    const none = "You have no open task on this order.";
    const allow = refuse([TASKS], 400);
    const client = open();
    await isThere();
    await stillAsks(client, 0);
    expect(screen.queryByText(none)).toBeNull();
    allow();
    act(() => {
      void client.refetchQueries({
        predicate: ({ state }) => state.status === "error",
      });
    });
    expect(await screen.findByText(none)).toBeVisible();
  });

  it("says why the tracker could not be read, and Try again asks it again", async () => {
    const user = userEvent.setup();
    const allow = refuse(
      [TRACKER],
      400,
      errorBody("VALIDATION_FAILED", "trace-tracker"),
    );
    open();
    expect(await screen.findByText(/trace-tracker/)).toBeVisible();
    allow();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await isThere();
  });

  it("is over before it is known whether a document waits to be confirmed, and says nothing of one", async () => {
    stubApi({ toConfirm: [ORDER] });
    stubFlow(() => flowOf(ORDER));
    const letGo = hold(TO_CONFIRM);
    const client = open(undefined, "?tab=documents");
    await isThere();
    await stillAsks(client, 1);
    expect(screen.queryByText(WAITS)).toBeNull();
    letGo();
    expect(await screen.findByText(WAITS)).toBeVisible();
  });

  it("ends with no word of a document to confirm when only another order has one", async () => {
    const calls = stubApi({ toConfirm: ["SO-0002"] });
    stubFlow(() => flowOf(ORDER));
    const client = open(undefined, "?tab=documents");
    await isThere();
    await stillAsks(client, 0);
    expect(screen.queryByText(WAITS)).toBeNull();
    // Only the first few come back, so the question has to name the order.
    const asked = calls.filter((call) =>
      call.includes("documentToConfirm=true"),
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`search=${ORDER}`);
  });

  it("is over for good: a part that is asked for again takes nothing away", async () => {
    const client = open();
    await isThere();
    const heading = title();
    hold(/\/workflows\/orders\/SO-0001\/flow$|\/workflows\/tasks$/);
    act(() => {
      client.removeQueries({ type: "inactive" });
      void client.resetQueries({
        predicate: ({ queryKey }) =>
          String(queryKey[0]).includes("/workflows/"),
      });
    });
    await stillAsks(client, 2);
    expect(title()).toBe(heading);
    expect(placeholder()).toBeNull();
  });

  it("goes on for an order that has another page", async () => {
    const client = open(
      <OrderPage
        orderNo={ORDER}
        isElsewhere={(order) => order.orderNo === ORDER}
      />,
    );
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
      expect(client.getQueryCache().getAll().length).toBeGreaterThan(3);
    });
    expect(placeholder()).not.toBeNull();
    expect(title()).toBeNull();
  });
});
