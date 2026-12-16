import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  answerWrite,
  draftDetail,
  fakeServer,
  http,
  HttpResponse,
  NEW_ORDER_NO,
  renderOrders,
  saved,
  server,
} from "./orderTestKit";

const ITEM = {
  no: "I-0001",
  description: "Norvale Wireless Mouse",
  partNumber: "NV-WM-100",
  brand: "Norvale",
  category: "peripherals",
  baseUnitOfMeasure: "PCS",
  inventory: "40.000",
  qtyOnSalesOrder: "0.000",
  qtyOnPurchOrder: "0.000",
  availableStock: "40.000",
  availability: "in_stock",
  vendorNo: "V-0001",
  vendorName: "Norvale Supply",
  unitPrice: {
    field: "item.unitPrice",
    classification: "internal",
    masked: false,
    value: "18.40",
    reason: null,
  },
};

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

const pause = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

describe("Save on the New order page, pressed before the item search answers", () => {
  it("is not thrown away: the order is sent once, with the line's item in it", async () => {
    const user = userEvent.setup();
    const api = fakeServer();
    // The item search of the line is held until the test lets it answer. The
    // page's own read of one item, which decides if prices show, is not.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/v1/master-data/items", async ({ request }) => {
        if (new URL(request.url).searchParams.get("pageSize") === "1") return;
        await held;
        return HttpResponse.json({
          data: [ITEM],
          meta: { page: 1, pageSize: 10, total: 1, mock: true },
        });
      }),
    );
    answerWrite(
      "post",
      "*/api/v1/orders",
      api.requests.posts,
      saved(draftDetail()),
    );
    const { router } = renderOrders("/orders/new");

    await user.type(
      await screen.findByRole("combobox", { name: /^Customer$/ }),
      "C-0001",
    );
    await user.click(await screen.findByRole("option", { name: /Quillon/ }));
    await user.type(
      screen.getByRole("textbox", { name: /PO number/ }),
      "PO-421",
    );
    await user.type(
      await screen.findByRole("combobox", { name: "Item, line 1" }),
      "I-0001{Enter}",
    );
    // No waiting for the item: straight on to the quantity, the price and Save.
    await user.click(screen.getByRole("textbox", { name: "Quantity, line 1" }));
    await user.keyboard("2");
    await user.type(
      screen.getByRole("textbox", { name: /Unit price, line 1/ }),
      "18.40",
    );
    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    await pause(60);
    expect(api.requests.posts).toHaveLength(0);

    release();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orders/${NEW_ORDER_NO}`);
    });
    expect(api.requests.posts).toEqual([
      expect.objectContaining({
        customerNo: "C-0001",
        externalDocumentNo: "PO-421",
        lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "18.40" }],
      }),
    ]);
  });
});
