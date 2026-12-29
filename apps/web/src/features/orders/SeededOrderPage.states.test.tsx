import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ORDER_SEED_LINE_PROBLEMS,
  ORDER_SEED_PROBLEMS,
} from "@orderpilot/shared";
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
import { axeViolations } from "@/test/axe";
import { held } from "@/test/held";
import { watchWords } from "@/test/watchWords";
import {
  fakeServer,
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

beforeAll(async () => {
  await i18n.loadNamespaces([
    "orders",
    "directions-orders",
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

const PATH = `/orders/new?document=${DOCUMENT_ID}`;

describe("the New order page started from a confirmed PO", () => {
  it("ignores a value that is not a uuid and opens the plain form", async () => {
    const seen = serveSeed();
    renderOrders("/orders/new?document=not-a-uuid");
    expect(
      await screen.findByRole("combobox", { name: /^Customer$/ }),
    ).toBeVisible();
    expect(screen.queryByRole("region", { name: "From the PO" })).toBeNull();
    expect(seen.asked).toBe(0);
    expect(screen.getByRole("textbox", { name: /PO number/ })).toHaveValue("");
  });

  it("draws a loading state while the seed is on its way", async () => {
    // The seed answers after a pause, so the loading state can be seen.
    server.use(
      http.get("*/api/v1/orders/from-document/:id", async () => {
        await new Promise((done) => setTimeout(done, 150));
        return HttpResponse.json({ data: seedOf() });
      }),
    );
    renderOrders(PATH);
    expect(await screen.findByText("Loading")).toBeInTheDocument();
    expect(await screen.findByText("From the PO")).toBeInTheDocument();
  });

  it("goes on loading until what the server knows of its lines is there too", async () => {
    const stock = held();
    let asked = 0;
    server.use(
      http.get("*/api/v1/master-data/available-stock", async () => {
        asked += 1;
        await stock.promise;
        return HttpResponse.json({
          data: [{ itemNo: "I-0001", availableStock: "40.000", unit: "PCS" }],
          meta: { mock: true },
        });
      }),
    );
    serveSeed(seedOf({ lines: [matchedLine()] }));
    const page = watchWords();
    const { client } = renderOrders(PATH);
    await waitFor(() => {
      expect(asked).toBe(1);
      expect(client.isFetching()).toBe(1);
    });
    expect(screen.getByText("Loading")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "From the PO" })).toBeNull();

    stock.release();
    expect(
      await screen.findByRole("region", { name: "From the PO" }),
    ).toBeVisible();
    expect(screen.getByText("40 PCS available")).toBeVisible();
    expect(page.went("Not known")).toBe(false);
  });

  it("starts the form from the seed, with the panel above it", async () => {
    serveSeed();
    renderOrders(PATH);
    const panel = await screen.findByRole("region", { name: "From the PO" });
    expect(
      within(panel).getByText(
        "Made from po-boxed-so-0102.pdf, confirmed by Support (demo) on 24 Dec 2026, 11:00 am.",
      ),
    ).toBeVisible();
    expect(
      within(panel).getByRole("link", { name: "Open the document" }),
    ).toHaveAttribute("href", `/upload?document=${DOCUMENT_ID}`);
    // The customer is never chosen for the person.
    expect(screen.getByRole("combobox", { name: /^Customer$/ })).toHaveValue(
      "",
    );
    expect(screen.getByRole("textbox", { name: /PO number/ })).toHaveValue(
      "PO-IN-4807",
    );
    expect(
      screen.getByRole("textbox", { name: "Quantity, line 1" }),
    ).toHaveValue("2");
    expect(
      screen.getByRole("textbox", { name: /Unit price, line 1/ }),
    ).toHaveValue("18.40");
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("starts a matched customer and a matched line as chosen", async () => {
    serveSeed(
      seedOf({
        customer: {
          printedNo: "C-0001",
          printedName: null,
          matchedNo: "C-0001",
          matchedName: "Quillon Harbour Traders",
          matchedOn: "customer_no",
          possibleMatches: [],
        },
        lines: [matchedLine()],
      }),
    );
    renderOrders(PATH);
    const panel = await screen.findByRole("region", { name: "From the PO" });
    expect(
      within(panel).getByText(
        "Matched on its number: C-0001 Quillon Harbour Traders.",
      ),
    ).toBeVisible();
    expect(
      within(panel).getByText(
        "Matched to I-0001 Norvale Wireless Mouse by part number.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("combobox", { name: /^Customer$/ })).toHaveValue(
      "C-0001  Quillon Harbour Traders",
    );
    expect(
      await screen.findByRole("combobox", { name: "Item, line 1" }),
    ).toHaveValue("I-0001  Norvale Wireless Mouse");
  });

  it("says when no customer looks like the PO's and this build cannot add one", async () => {
    serveSeed(
      seedOf({
        customer: {
          printedNo: null,
          printedName: "Zephyr Wholesale",
          matchedNo: null,
          matchedName: null,
          matchedOn: null,
          possibleMatches: [],
        },
      }),
    );
    renderOrders(PATH);
    expect(
      await screen.findByText(/This build cannot add a customer/),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Use customer/ })).toBeNull();
  });

  it("says each problem of a line in words and leaves its price empty", async () => {
    const [line] = seedOf().lines;
    if (!line) throw new Error("fixture");
    serveSeed(
      seedOf({
        lines: [
          {
            ...line,
            unitPrice: null,
            printedUnitPrice: "46.1730",
            problems: ["price_more_decimals"],
          },
        ],
      }),
    );
    renderOrders(PATH);
    expect(
      await screen.findByText(
        "The PO price has more decimals than an order holds. Type the agreed price. Nothing is rounded.",
      ),
    ).toBeVisible();
    expect(screen.getByText(/unit price 46.1730/)).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: /Unit price, line 1/ }),
    ).toHaveValue("");
  });

  describe("with no PO date", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("starts on today's date, says both problems, and still offers Save", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-24T04:00:00.000Z"));
      serveSeed(
        seedOf({
          orderDate: null,
          shipmentDate: null,
          problems: ["po_date_missing", "dates_out_of_order"],
        }),
      );
      renderOrders(PATH);
      const panel = await screen.findByRole("region", { name: "From the PO" });
      expect(
        within(panel).getByText(
          "The PO has no date, so the order starts on today's date.",
        ),
      ).toBeVisible();
      expect(
        within(panel).getByText(
          "The required date is before the PO date, so the shipment date is left empty.",
        ),
      ).toBeVisible();
      expect(screen.getByLabelText(/Order date/)).toHaveValue("2026-12-24");
      expect(screen.getByLabelText(/Shipment date/)).toHaveValue("");
      expect(screen.getByRole("button", { name: /^Save$/ })).toBeVisible();
    });
  });

  it("has words for every problem the seed can name", () => {
    for (const problem of ORDER_SEED_PROBLEMS) {
      expect(i18n.exists(`orders:fromPo.problems.document.${problem}`)).toBe(
        true,
      );
    }
    for (const problem of ORDER_SEED_LINE_PROBLEMS) {
      expect(i18n.exists(`orders:fromPo.problems.line.${problem}`)).toBe(true);
    }
  });

  it("shows a seed that is blocked, with each problem, and no form", async () => {
    serveSeed(
      seedOf({ blocked: true, problems: ["currency_not_usd", "no_lines"] }),
    );
    renderOrders(PATH);
    expect(
      await screen.findByText("This PO cannot start an order"),
    ).toBeVisible();
    expect(screen.getByText(/The PO is not in USD/)).toBeVisible();
    expect(screen.getByText("The PO has no item lines.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Save$/ })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Open the document" }),
    ).toHaveAttribute("href", `/upload?document=${DOCUMENT_ID}`);
  });

  it("links to the order that was already made", async () => {
    refuseSeed(409, "CONFLICT", [
      { path: "document", message: "order_made" },
      { path: "existingOrderNo", message: "SO-20261224-0007" },
    ]);
    renderOrders(PATH);
    expect(
      await screen.findByText("An order was already made from this document"),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open order SO-20261224-0007" }),
    ).toHaveAttribute("href", "/orders/SO-20261224-0007");
  });

  it("leads back to the document when it is not confirmed", async () => {
    refuseSeed(409, "CONFLICT", [
      { path: "document", message: "not_confirmed" },
    ]);
    renderOrders(PATH);
    expect(
      await screen.findByText(/This document is not confirmed any more/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open the document" }),
    ).toHaveAttribute("href", `/upload?document=${DOCUMENT_ID}`);
  });

  it("says a document that is not a customer PO makes no order", async () => {
    refuseSeed(409, "CONFLICT", [
      { path: "document", message: "not_a_customer_po" },
    ]);
    renderOrders(PATH);
    expect(
      await screen.findByText(/is not a customer PO, so no order can be made/),
    ).toBeVisible();
    expect(screen.queryByText("not_a_customer_po")).toBeNull();
  });

  it("says not found for a document that is not there or not the person's", async () => {
    refuseSeed(404, "NOT_FOUND", null, "Document was not found.");
    renderOrders(PATH);
    expect(
      await screen.findByText(
        "This document was not found, or it is not one of yours.",
      ),
    ).toBeVisible();
  });

  it("says a role refused by the server may not make an order from it", async () => {
    refuseSeed(403, "FORBIDDEN");
    renderOrders(PATH);
    expect(
      await screen.findByText("You may not make an order from a document."),
    ).toBeVisible();
  });

  it("shows an error with a retry and the trace id, and asks again", async () => {
    const user = userEvent.setup();
    refuseSeed(500, "INTERNAL_ERROR");
    renderOrders(PATH);
    expect(await screen.findByText("trace-seed-7")).toBeVisible();
    serveSeed();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("region", { name: "From the PO" }),
    ).toBeVisible();
  });

  it("asks nothing of a role that may not start an order", async () => {
    const seen = serveSeed();
    renderOrders(PATH, "WAREHOUSE");
    await screen.findByText(/You do not have access|may not/i);
    await waitFor(() => {
      expect(seen.asked).toBe(0);
    });
  });
});
