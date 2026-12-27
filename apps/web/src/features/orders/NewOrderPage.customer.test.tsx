import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { customerRecord } from "@/features/master-data/masterDataTestKit";
import { draftKey } from "@/lib/draft-store";
import { sessionFor } from "@/test/fixtures";
import {
  answerWrite,
  draftDetail,
  errorBody,
  fakeServer,
  http,
  HttpResponse,
  NEW_ORDER_NO,
  renderOrders,
  saved,
  server,
} from "./orderTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces([
    "orders",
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
});

const FROM_CUSTOMER = "/orders/new?customer=C-0003";
const FROM_PO = "/orders/new?document=0b1d0c1e-7a52-4a37-9a5e-1f8a7a4f0d11";
const customer = () => screen.findByRole("combobox", { name: /^Customer$/ });
const poNumber = () => screen.getByRole("textbox", { name: /PO number/ });
const save = () => screen.getByRole("button", { name: /^Save$/ });

type Answer = Response | Promise<Response>;

/** Answers the customer's record, and counts how often it is asked for. */
function answerCustomer(
  reply: (no: string) => Answer = () => HttpResponse.json(customerRecord()),
) {
  const reads = { count: 0 };
  server.use(
    http.get("*/api/v1/master-data/customers/:no", ({ params }) => {
      reads.count += 1;
      return reply(String(params.no));
    }),
  );
  return reads;
}

/** Holds a read back until the function it gives is called. The answer is the next handler's. */
function holdBack(path: string) {
  const held = Promise.withResolvers<undefined>();
  server.use(
    http.get(path, async () => {
      await held.promise;
    }),
  );
  return () => {
    held.resolve(undefined);
  };
}

/** Notes every address that is asked for while `during` runs. */
async function askedWhile(during: () => Promise<unknown>): Promise<string[]> {
  const asked: string[] = [];
  const note = ({ request }: { request: Request }) => {
    asked.push(new URL(request.url).pathname);
  };
  server.events.on("request:start", note);
  await during();
  server.events.removeListener("request:start", note);
  return asked;
}

describe("a new order opened from a customer's page", () => {
  it("starts with that customer, and is not changed by it", async () => {
    fakeServer();
    answerCustomer();
    renderOrders(FROM_CUSTOMER);
    expect(await customer()).toHaveValue("C-0003  Synthetic Traders");
    expect(poNumber()).toHaveValue("");
    // Nothing was typed, so there is nothing to save, and nothing to lose.
    expect(save()).toHaveAttribute("aria-disabled", "true");
    expect(localStorage).toHaveLength(0);
  });

  it("sends that customer's number with the order", async () => {
    const user = userEvent.setup();
    const { requests } = fakeServer();
    answerCustomer();
    const { router } = renderOrders(FROM_CUSTOMER);
    await customer();
    await user.type(poNumber(), "PO-7731");
    await user.type(
      screen.getByRole("combobox", { name: "Item, line 1" }),
      "I-0001{Enter}",
    );
    const quantity = screen.getByRole("textbox", { name: "Quantity, line 1" });
    await waitFor(() => {
      expect(quantity).toHaveFocus();
    });
    await user.keyboard("2");
    await user.type(
      screen.getByRole("textbox", { name: /Unit price, line 1/ }),
      "18.40",
    );
    answerWrite(
      "post",
      "*/api/v1/orders",
      requests.posts,
      saved(draftDetail()),
    );
    await user.click(screen.getByRole("button", { name: /Save and new/ }));
    await screen.findByText(
      `Order ${NEW_ORDER_NO} saved. Ready for the next one.`,
    );
    expect(requests.posts).toEqual([
      expect.objectContaining({ customerNo: "C-0003" }),
    ]);
    // The next order is for the same customer, as the page's address says.
    expect(router.state.location.search).toBe("?customer=C-0003");
    expect(await customer()).toHaveValue("C-0003  Synthetic Traders");
    expect(poNumber()).toHaveValue("");
  });

  it("is never covered by an order typed earlier for someone else", async () => {
    const user = userEvent.setup();
    fakeServer();
    answerCustomer();
    const first = renderOrders("/orders/new");
    await customer();
    await user.type(poNumber(), "PO-OTHER");
    first.unmount();

    const second = renderOrders(FROM_CUSTOMER);
    expect(await customer()).toHaveValue("C-0003  Synthetic Traders");
    expect(poNumber()).toHaveValue("");
    await user.type(poNumber(), "PO-MINE");
    second.unmount();

    // Each comes back where it was typed.
    const third = renderOrders("/orders/new");
    await customer();
    expect(poNumber()).toHaveValue("PO-OTHER");
    third.unmount();
    renderOrders(FROM_CUSTOMER);
    await customer();
    expect(poNumber()).toHaveValue("PO-MINE");
    const viewer = sessionFor("SUPPORT").user.id;
    expect(
      localStorage.getItem(draftKey(viewer, "order.new.C-0003")),
    ).not.toBeNull();
  });

  it("opens the plain form when the address changes to a plain new order", async () => {
    const user = userEvent.setup();
    fakeServer();
    answerCustomer();
    const { router } = renderOrders(FROM_CUSTOMER);
    await customer();
    await user.type(poNumber(), "PO-MINE");
    await act(() => router.navigate("/orders/new"));
    await waitFor(() => {
      expect(poNumber()).toHaveValue("");
    });
    expect(await customer()).toHaveValue("");
  });

  it("has the right customer again when the browser goes back to another one's form", async () => {
    fakeServer();
    const reads = answerCustomer((no) =>
      HttpResponse.json(
        customerRecord(no === "C-0004" ? { no, name: "Other Traders" } : {}),
      ),
    );
    const { router } = renderOrders(FROM_CUSTOMER);
    await customer();
    await act(() => router.navigate("/orders/new?customer=C-0004"));
    expect(await customer()).toHaveValue("C-0004  Other Traders");
    // The first one is known by now, so no waiting page stands between the two forms.
    await act(() => router.navigate(-1));
    await waitFor(async () => {
      expect(await customer()).toHaveValue("C-0003  Synthetic Traders");
    });
    expect(reads.count).toBeGreaterThanOrEqual(2);
  });
});

describe("a new order that waits for its customer", () => {
  it.each([
    ["the customer is", "*/api/v1/master-data/customers/:no"],
    // They say whether the role may see a price.
    ["the items are", "*/api/v1/master-data/items"],
  ])("draws no form before %s there", async (_, path) => {
    fakeServer();
    answerCustomer();
    const letGo = holdBack(path);
    const { client } = renderOrders(FROM_CUSTOMER);
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    // What an answer changes is drawn a moment after it came.
    await act(() => new Promise((passed) => setTimeout(passed, 20)));
    expect(client.isFetching()).toBe(1);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("combobox")).toBeNull();
    letGo();
    expect(await customer()).toHaveValue("C-0003  Synthetic Traders");
  });

  it("asks for no customer when the address names none", async () => {
    fakeServer();
    const asked = await askedWhile(async () => {
      renderOrders("/orders/new");
      await customer();
    });
    expect(asked).toEqual(["/api/v1/master-data/items"]);
  });

  it("offers another try when the items cannot be read, and then has the customer", async () => {
    const user = userEvent.setup();
    fakeServer();
    answerCustomer();
    server.use(
      http.get(
        "*/api/v1/master-data/items",
        () =>
          HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-items-1"), {
            status: 500,
          }),
        { once: true },
      ),
    );
    renderOrders(FROM_CUSTOMER);
    expect(await screen.findByRole("alert")).toHaveTextContent("trace-items-1");
    expect(screen.queryByRole("combobox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await customer()).toHaveValue("C-0003  Synthetic Traders");
  });
});

describe("a new order whose customer cannot be read", () => {
  it.each([
    ["is not there", 404, "NOT_FOUND"],
    ["fails", 500, "INTERNAL_ERROR"],
  ] as const)(
    "opens the plain form when the number %s",
    async (_, status, code) => {
      fakeServer();
      const reads = answerCustomer(() =>
        HttpResponse.json(errorBody(code), { status }),
      );
      // Other reads are tried again. This one is only a start, so the form does not wait for it twice.
      renderOrders(FROM_CUSTOMER, "SUPPORT", [], 1);
      expect(await customer()).toHaveValue("");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(reads.count).toBe(1);
    },
  );

  it("keeps what is typed when the customer can be read after all", async () => {
    const user = userEvent.setup();
    fakeServer();
    let ready = false;
    const reads = answerCustomer(() =>
      ready
        ? HttpResponse.json(customerRecord())
        : HttpResponse.json(errorBody("INTERNAL_ERROR"), { status: 500 }),
    );
    const { client } = renderOrders(FROM_CUSTOMER);
    await customer();
    await user.type(poNumber(), "PO-7731");
    ready = true;
    await act(() => client.invalidateQueries());
    expect(reads.count).toBe(2);
    expect(poNumber()).toHaveValue("PO-7731");
    expect(await customer()).toHaveValue("");
  });

  it("does not ask for a number that cannot be one", async () => {
    fakeServer();
    const reads = answerCustomer();
    renderOrders("/orders/new?customer=../vendors");
    expect(await customer()).toHaveValue("");
    expect(reads.count).toBe(0);
  });

  it.each([
    ["a customer", FROM_CUSTOMER],
    ["a confirmed PO", FROM_PO],
  ])(
    "asks nothing for a role that may not start an order, when the address names %s",
    async (_, path) => {
      fakeServer();
      const asked = await askedWhile(async () => {
        renderOrders(path, "WAREHOUSE");
        await screen.findByText(
          "Your role may read orders but not start them.",
        );
      });
      expect(asked).toEqual([]);
    },
  );
});

describe("a new order from a confirmed PO", () => {
  it("lets the PO say who the customer is, whatever else the address names", async () => {
    fakeServer();
    const reads = answerCustomer();
    let seeds = 0;
    server.use(
      http.get("*/api/v1/orders/from-document/:id", () => {
        seeds += 1;
        return HttpResponse.json(errorBody("NOT_FOUND"), { status: 404 });
      }),
    );
    renderOrders(`${FROM_PO}&customer=C-0003`);
    await waitFor(() => {
      expect(seeds).toBe(1);
    });
    expect(reads.count).toBe(0);
  });
});
