import { act, screen, waitFor, within } from "@testing-library/react";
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
import { sessionFor } from "@/test/fixtures";
import { headBlocks } from "@/test/headBlocks";
import { held } from "@/test/held";
import { must } from "@/test/must";
import OrdersScreen from "./OrdersScreen";
import { loadNamespaces, renderAt, SPECS, stubApi } from "./ordersTestKit";

/** The orders as the API lists them, which is not the order they are shown in. */
const LISTED = [...SPECS].reverse();

const pathOf = (input: RequestInfo | URL) =>
  input instanceof Request ? input.url : input.toString();

/** Lays something before the answers of one address, over the API of the kit. */
function before(
  address: RegExp,
  first: () => Promise<Response | undefined>,
): void {
  const answer = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) =>
      (address.test(pathOf(input)) ? await first() : undefined) ??
      answer(input, init),
  );
}

const links = () => screen.queryAllByRole("link", { name: /^SO-\d+$/ });
const numbers = () => links().map((link) => link.textContent);
/** The note and the page numbers under the list, and whether they are kept back. */
const footWaits = () =>
  must(document.querySelector(".od-foot")).getAttribute("data-held");
/** What the foot says about the count. */
const footSays = () =>
  must(document.querySelector('.od-foot [role="status"]')).textContent;
/** The headings of the list, each with the button that sorts by it. */
const headings = () =>
  screen
    .getAllByRole("columnheader")
    .map((heading) => heading.querySelector("button")?.textContent);
/** The late one first, and the closed one last. */
const IN_ORDER = ["SO-0001", "SO-0002", "SO-0003", "SO-0004"];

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

describe("the Orders list while its answers come one by one", () => {
  it.each([
    ["which orders are late", /\/tracker\/orders\?pageSize=/],
    ["which hold a document to confirm", /documentToConfirm=true/],
    ["at which step each status is", /\/tracker\/flow/],
  ])("shows no row until it knows %s", async (_what, address) => {
    stubApi({ specs: LISTED });
    const gate = held();
    before(address, () => gate.promise.then(() => undefined));
    const client = createQueryClient();
    renderAt(<OrdersScreen />, "/orders", client);

    // Everything else has answered, the orders themselves too.
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
      expect(
        client.getQueryCache().findAll({ predicate: (q) => !!q.state.data }),
      ).not.toHaveLength(0);
    });
    expect(links()).toEqual([]);
    // Nor a number that would be counted anew: a grey block keeps its place,
    // as wide as the three digits of All or the two of the others, and still.
    const all = screen.getByRole("tab", { name: "All" });
    const counts = screen
      .getAllByRole("tab")
      .map((tab) => tab.querySelector('[data-slot="skeleton"]')?.className);
    const digits = (three: boolean): unknown =>
      expect.stringMatching(three ? /\bw-5\.25\b/ : /\bw-3\.5\b/);
    expect(counts).toEqual([
      digits(true),
      digits(false),
      digits(false),
      undefined,
    ]);
    expect(counts.join(" ")).not.toContain("dx-shimmer");
    // In the head as well: the count, the samples and the past-due pill.
    expect(headBlocks()).toHaveLength(3);
    // Nor what stands under the list: nobody knows yet how long that is.
    expect(footWaits()).toBe("yes");
    expect(footSays()).toBe("");
    // The columns keep their widths, so their names are there at once.
    const named = headings();
    expect(named.filter(Boolean)).not.toEqual([]);

    gate.release();
    await waitFor(() => {
      expect(numbers()).toEqual(IN_ORDER);
    });
    expect(within(all).getByText("4")).toBeVisible();
    expect(headBlocks()).toEqual([]);
    expect(footWaits()).toBe("no");
    expect(footSays()).toBe("Showing 1 to 4 of 4");
    expect(headings()).toEqual(named);
  });

  it("says at once that the orders cannot be read, whatever is still on its way", async () => {
    stubApi({ ordersFail: true });
    const gate = held();
    before(/\/tracker\/flow/, () => gate.promise.then(() => undefined));
    renderAt(<OrdersScreen />, "/orders", createQueryClient());
    expect(await screen.findByRole("alert")).toHaveTextContent("trace-123");
    expect(headBlocks()).toEqual([]);
    expect(footWaits()).toBe("no");
    gate.release();
  });

  it("takes no row away when one that could not be read is asked for again", async () => {
    stubApi({ specs: LISTED });
    let asked = 0;
    before(/\/tracker\/flow/, () => {
      asked += 1;
      return asked === 1
        ? Promise.resolve(Response.json(null, { status: 400 }))
        : new Promise(() => undefined);
    });
    const client = createQueryClient();
    renderAt(<OrdersScreen />, "/orders", client);
    await waitFor(() => {
      expect(links()).toHaveLength(SPECS.length);
    });
    const [first] = links();
    act(() => {
      void client.refetchQueries({
        predicate: ({ queryKey }) =>
          String(queryKey[0]).endsWith("/tracker/flow"),
      });
    });
    await waitFor(() => {
      expect(asked).toBe(2);
      expect(client.isFetching()).toBe(1);
    });
    expect(links()).toHaveLength(SPECS.length);
    expect(first).toBeInTheDocument();
    expect(footWaits()).toBe("no");
  });

  it("does not wait for one that has failed: the list is of use without it", async () => {
    stubApi({ specs: LISTED });
    let asked = 0;
    before(/\/tracker\/flow/, () => {
      asked += 1;
      // It fails once, and what is asked again never answers.
      return asked === 1
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: "INTERNAL_ERROR",
                  message: "x",
                  details: null,
                  traceId: "trace-flow",
                },
              }),
              { status: 500, headers: { "Content-Type": "application/json" } },
            ),
          )
        : new Promise(() => undefined);
    });
    renderAt(<OrdersScreen />, "/orders");
    await waitFor(() => {
      expect(links()).toHaveLength(SPECS.length);
    });
    expect(must(numbers()[0])).toBe("SO-0001");
  });
});
