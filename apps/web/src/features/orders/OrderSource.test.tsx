import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { fakeServer, NEW_ORDER_NO, renderOrders } from "./orderTestKit";
import { DOCUMENT_ID, serveSeed, serveSource } from "./seedTestKit";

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

const CONFIRMED_AT = "2026-12-24T03:00:00.000Z";
const MINE = {
  mine: true,
  documentId: DOCUMENT_ID,
  fileName: "po-boxed-so-0102.pdf",
  confirmedAt: CONFIRMED_AT,
  confirmedByYou: true,
};
const NOT_MINE = {
  mine: false,
  documentId: null,
  fileName: null,
  confirmedAt: CONFIRMED_AT,
  confirmedByYou: false,
};

/** The footer's attachments, once the form is drawn. */
const footer = async () =>
  within(
    await waitFor(() => {
      const node = document.querySelector<HTMLElement>(".df-footer");
      if (!node) throw new Error("no footer yet");
      return node;
    }),
  );

async function openTab() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("tab", { name: /^Documents/ }));
  return screen.findByRole("tabpanel", { name: /^Documents/ });
}

describe("the source of a saved draft, in its footer and its Documents tab", () => {
  it("names the file and links to the document for its owner", async () => {
    serveSource(MINE);
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    const link = await (
      await footer()
    ).findByRole("link", {
      name: "Made from po-boxed-so-0102.pdf",
    });
    expect(link).toHaveAttribute("href", `/upload?document=${DOCUMENT_ID}`);
    const panel = await openTab();
    expect(
      within(panel).getByRole("link", {
        name: "Made from po-boxed-so-0102.pdf",
      }),
    ).toHaveAttribute("href", `/upload?document=${DOCUMENT_ID}`);
    expect(within(panel).getByText(/^You confirmed it, /)).toBeVisible();
  });

  it("says Made from a customer PO with no link for anyone else", async () => {
    serveSource(NOT_MINE);
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    expect(
      await (await footer()).findByText("Made from a customer PO"),
    ).toBeVisible();
    expect((await footer()).queryByRole("link")).toBeNull();
    const panel = await openTab();
    expect(within(panel).getByText("Made from a customer PO")).toBeVisible();
    expect(within(panel).queryByRole("link")).toBeNull();
    expect(within(panel).queryByText(/po-boxed/)).toBeNull();
    expect(within(panel).queryByText(/You confirmed/)).toBeNull();
  });

  it("keeps the empty footer and tab for an order typed in", async () => {
    serveSource(null);
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    expect(
      await (await footer()).findByText("No attachments yet."),
    ).toBeVisible();
    const panel = await openTab();
    expect(within(panel).getByText("Nothing here yet.")).toBeVisible();
    expect((await footer()).queryByText(/Made from/)).toBeNull();
  });

  it("lists the document of a form started from a PO in its footer", async () => {
    serveSeed();
    renderOrders(`/orders/new?document=${DOCUMENT_ID}`);
    expect(
      await (
        await footer()
      ).findByRole("link", {
        name: "Made from po-boxed-so-0102.pdf",
      }),
    ).toHaveAttribute("href", `/upload?document=${DOCUMENT_ID}`);
  });
});
