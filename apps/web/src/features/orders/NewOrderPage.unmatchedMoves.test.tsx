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

function setUp() {
  const user = userEvent.setup();
  const api = fakeServer();
  server.use(
    http.get("*/api/v1/master-data/customers", ({ request }) =>
      request.url.includes("ZZZ")
        ? HttpResponse.json({
            data: [],
            meta: { page: 1, pageSize: 10, total: 0, mock: true },
          })
        : undefined,
    ),
  );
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
  return { user, api, router };
}

async function withTwoLines() {
  const set = setUp();
  await fillFirstLine(set.user);
  await set.user.click(screen.getByRole("button", { name: "Add line" }));
  return set;
}

describe("Save when the held text has moved or is not left by Tab", () => {
  it("follows the cell when a line above it is removed", async () => {
    const { user, api } = await withTwoLines();
    // Line 2 is complete too, so that after the removal only the held text of
    // the third line, now the second, can stop the save.
    await user.type(await item(2), "I-0001{Enter}");
    await user.click(screen.getByRole("textbox", { name: "Quantity, line 2" }));
    await user.keyboard("3");
    await user.type(
      screen.getByRole("textbox", { name: /Unit price, line 2/ }),
      "18.40",
    );
    await user.click(screen.getByRole("button", { name: "Add line" }));
    await user.type(await item(3), "ZZZ-NOPE");
    await user.tab();
    await user.click(screen.getByRole("button", { name: "Remove line 1" }));
    const moved = await item(2);
    expect(moved).toHaveValue("ZZZ-NOPE");
    await user.click(save());
    await waitFor(() => {
      expect(moved).toHaveFocus();
    });
    expect(api.requests.posts).toHaveLength(0);
    expect(moved).toHaveAttribute("aria-invalid", "true");
    expect(moved).toHaveAccessibleDescription(/Choose/);
  });

  it("holds Ctrl+S pressed while the cell still has the focus", async () => {
    const { user, api } = await withTwoLines();
    const second = await item(2);
    await user.type(second, "ZZZ-NOPE");
    expect(second).toHaveFocus();
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => {
      expect(
        screen.getByText("Choose one of the records in the list."),
      ).toBeVisible();
    });
    await waitFor(() => {
      expect(second).toHaveFocus();
    });
    expect(api.requests.posts).toHaveLength(0);
  });

  it("holds the save for a customer typed that names no customer", async () => {
    const { user, api } = setUp();
    const customer = await screen.findByRole("combobox", {
      name: /^Customer$/,
    });
    await user.type(customer, "ZZZ-NOPE");
    await user.tab();
    await user.type(
      screen.getByRole("textbox", { name: /PO number/ }),
      "PO-463",
    );
    await user.type(await item(1), "I-0001{Enter}");
    await user.click(screen.getByRole("textbox", { name: "Quantity, line 1" }));
    await user.keyboard("2");
    await user.type(
      screen.getByRole("textbox", { name: /Unit price, line 1/ }),
      "18.40",
    );
    await user.click(save());
    await waitFor(() => {
      expect(customer).toHaveFocus();
    });
    expect(api.requests.posts).toHaveLength(0);
    expect(customer).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText("Choose the customer from the list."),
    ).toBeVisible();
    expect(
      screen.queryByText("Choose one of the records in the list."),
    ).toBeNull();
  });
});
