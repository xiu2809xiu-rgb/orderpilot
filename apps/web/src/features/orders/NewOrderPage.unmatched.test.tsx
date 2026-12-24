import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  answerWrite,
  draftDetail,
  fakeServer,
  http,
  HttpResponse,
  server,
  NEW_ORDER_NO,
  renderOrders,
  saved,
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

type User = ReturnType<typeof userEvent.setup>;

const save = () => screen.getByRole("button", { name: /^Save$/ });
const item = (line: number) =>
  screen.findByRole("combobox", { name: `Item, line ${String(line)}` });

/** Line 1 complete, so that only the second line decides the save. */
async function fillFirstLine(user: User) {
  await user.type(
    await screen.findByRole("combobox", { name: /^Customer$/ }),
    "C-0001",
  );
  await user.click(await screen.findByRole("option", { name: /Quillon/ }));
  await user.type(screen.getByRole("textbox", { name: /PO number/ }), "PO-463");
  await user.type(await item(1), "I-0001{Enter}");
  await user.click(screen.getByRole("textbox", { name: "Quantity, line 1" }));
  await user.keyboard("2");
  await user.type(
    screen.getByRole("textbox", { name: /Unit price, line 1/ }),
    "18.40",
  );
}

async function setUp() {
  const user = userEvent.setup();
  const api = fakeServer();
  // No item has this text; the page's other searches answer as before.
  server.use(
    http.get("*/api/v1/master-data/items", ({ request }) =>
      request.url.includes("ZZZ")
        ? HttpResponse.json({
            data: [],
            meta: { page: 1, pageSize: 10, total: 0, mock: true },
          })
        : undefined,
    ),
  );
  answerWrite(
    "post",
    "*/api/v1/orders",
    api.requests.posts,
    saved(draftDetail()),
  );
  const { router } = renderOrders("/orders/new");
  await fillFirstLine(user);
  await user.click(screen.getByRole("button", { name: "Add line" }));
  return { user, api, router };
}

describe("Save with text in an item cell that names no item", () => {
  it("sends nothing, says why on the cell and focuses it", async () => {
    const { user, api } = await setUp();
    const second = await item(2);
    await user.type(second, "ZZZ-NOPE{Enter}");
    expect(
      await screen.findByText(
        'No item matches "ZZZ-NOPE". Check the part number.',
      ),
    ).toBeVisible();

    await user.click(save());
    await waitFor(() => {
      expect(second).toHaveFocus();
    });
    expect(api.requests.posts).toHaveLength(0);
    expect(second).toHaveValue("ZZZ-NOPE");
    expect(second).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText('No item matches "ZZZ-NOPE". Check the part number.'),
    ).toBeVisible();
  });

  it("holds the save when the cell was only left, with no Enter", async () => {
    const { user, api } = await setUp();
    const second = await item(2);
    await user.type(second, "ZZZ-NOPE");
    await user.click(save());
    await waitFor(() => {
      expect(second).toHaveFocus();
    });
    expect(api.requests.posts).toHaveLength(0);
  });

  it("lets the save through once the text is cleared", async () => {
    const { user, api, router } = await setUp();
    const second = await item(2);
    await user.type(second, "ZZZ-NOPE{Enter}");
    await screen.findByText(/No item matches/);
    await user.clear(second);
    await user.click(save());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orders/${NEW_ORDER_NO}`);
    });
    expect(api.requests.posts).toHaveLength(1);
    expect(api.requests.posts[0]).toEqual(
      expect.objectContaining({
        lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "18.40" }],
      }),
    );
  });

  it("does not hold the save for an empty line at the end", async () => {
    const { user, api, router } = await setUp();
    await user.click(save());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orders/${NEW_ORDER_NO}`);
    });
    expect(api.requests.posts).toHaveLength(1);
  });
});
