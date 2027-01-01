import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  answerWrite,
  draftDetail,
  fakeServer,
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

type Named = string | RegExp | ((name: string) => boolean);

const box = (name: Named) => screen.getByRole("textbox", { name });
const save = () => screen.getByRole("button", { name: /^Save$/ });
const keptDraft = () =>
  Object.entries(localStorage)
    .filter(([key]) => key.includes(".order."))
    .map(([, value]) => String(value))
    .join();

/** Fills one line of the grid by the item's number, as a person does. */
async function fillLine(
  user: User,
  line: number,
  values: { quantity: string; price: string },
) {
  await user.type(
    await screen.findByRole("combobox", { name: `Item, line ${String(line)}` }),
    "I-0001{Enter}",
  );
  const quantity = box(`Quantity, line ${String(line)}`);
  await waitFor(() => {
    expect(quantity).toHaveFocus();
  });
  await user.keyboard(values.quantity);
  await user.type(
    box((name) => name.startsWith(`Unit price, line ${String(line)}`)),
    values.price,
  );
  await waitFor(() => {
    expect(screen.getAllByText(/40 PCS available/)).toHaveLength(line);
  });
  await waitFor(() => {
    expect(keptDraft()).toContain(values.price);
  });
}

async function typeNewOrder(user: User) {
  await user.type(
    await screen.findByRole("combobox", { name: /^Customer$/ }),
    "C-0001",
  );
  await user.click(await screen.findByRole("option", { name: /Quillon/ }));
  await user.type(box(/PO number/), "PO-7731");
  await fillLine(user, 1, { quantity: "2", price: "18.40" });
}

describe("an order that was left before it was saved", () => {
  it("comes back, and can be saved as it stands", async () => {
    const user = userEvent.setup();
    const { requests } = fakeServer();
    const first = renderOrders("/orders/new");
    await typeNewOrder(user);
    first.unmount();

    renderOrders("/orders/new");
    expect(await screen.findByText(/^Draft restored\./)).toBeVisible();
    expect(box("Quantity, line 1")).toHaveValue("2");
    answerWrite(
      "post",
      "*/api/v1/orders",
      requests.posts,
      saved(draftDetail()),
    );
    await user.click(save());
    await waitFor(() => {
      expect(requests.posts).toHaveLength(1);
    });
    expect(requests.posts[0]).toMatchObject({
      customerNo: "C-0001",
      externalDocumentNo: "PO-7731",
      lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "18.40" }],
    });
  });

  it("is said to stay as a draft before the page is left", async () => {
    const user = userEvent.setup();
    fakeServer();
    const { router } = renderOrders("/orders/new");
    await typeNewOrder(user);
    await act(async () => {
      await router.navigate("/orders");
    });
    const question = await screen.findByRole("dialog", {
      name: "Leave without saving?",
    });
    expect(question).toHaveTextContent(
      "They stay as a draft on this device and come back when you open this form again.",
    );
  });

  it("keeps a line that was added to a saved draft, and can be saved with it", async () => {
    const user = userEvent.setup();
    const { requests } = fakeServer();
    const first = renderOrders(`/orders/${NEW_ORDER_NO}`);
    await user.click(await screen.findByRole("button", { name: "Add line" }));
    await fillLine(user, 2, { quantity: "3", price: "17.25" });
    first.unmount();

    renderOrders(`/orders/${NEW_ORDER_NO}`);
    expect(await screen.findByText(/^Draft restored\./)).toBeVisible();
    answerWrite(
      "patch",
      "*/api/v1/orders/:orderNo",
      requests.patches,
      saved(draftDetail({ version: 4 }), 200),
    );
    await user.click(save());
    await waitFor(() => {
      expect(requests.patches).toHaveLength(1);
    });
    expect(requests.patches[0]).toMatchObject({
      version: 3,
      lines: [
        { itemNo: "I-0001", quantity: "2", unitPrice: "18.40" },
        { itemNo: "I-0001", quantity: "3", unitPrice: "17.25" },
      ],
    });
  });

  it("shows the stock of every line again, of one that was added too", async () => {
    const user = userEvent.setup();
    fakeServer();
    const first = renderOrders(`/orders/${NEW_ORDER_NO}`);
    await user.click(await screen.findByRole("button", { name: "Add line" }));
    await fillLine(user, 2, { quantity: "3", price: "17.25" });
    first.unmount();

    renderOrders(`/orders/${NEW_ORDER_NO}`);
    await screen.findByText(/^Draft restored\./);
    await waitFor(() => {
      expect(screen.getAllByText(/40 PCS available/)).toHaveLength(2);
    });
  });
});
