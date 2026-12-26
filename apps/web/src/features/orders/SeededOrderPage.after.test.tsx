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
import i18n from "@/i18n";
import {
  getDocumentsFieldsQueryKey,
  getDocumentsReadQueryKey,
} from "@/lib/api/generated/endpoints/documents/documents";
import { getOrdersSeedQueryKey } from "@/lib/api/generated/endpoints/orders/orders";
import { useSessionStore } from "@/stores/session";
import {
  answerWrite,
  draftDetail,
  fakeServer,
  NEW_ORDER_NO,
  renderOrders,
  saved,
} from "./orderTestKit";
import { DOCUMENT_ID, refuseSeed, serveSeed, serveSource } from "./seedTestKit";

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
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const PATH = `/orders/new?document=${DOCUMENT_ID}`;
const FILE = "po-boxed-so-0102.pdf";

/** The session of a real deployment: the upload page is not open to it. */
function leaveDemo() {
  vi.stubEnv("DEV", false);
  act(() => {
    useSessionStore.setState((state) => ({
      session: state.session ? { ...state.session, demo: false } : null,
    }));
  });
}

const footer = () => {
  const node = document.querySelector<HTMLElement>(".df-footer");
  if (!node) throw new Error("no footer yet");
  return within(node);
};

describe("where the document page is not open to the session", () => {
  it("names the file on the seeded form and offers no link to the page", async () => {
    fakeServer();
    serveSeed();
    renderOrders(PATH);
    leaveDemo();
    const panel = await screen.findByRole("region", { name: "From the PO" });
    expect(
      within(panel).getByText(new RegExp(`Made from ${FILE}`)),
    ).toBeVisible();
    expect(within(panel).queryByRole("link")).toBeNull();
    await waitFor(() => {
      expect(footer().getByText(`Made from ${FILE}`)).toBeVisible();
    });
    expect(footer().queryByRole("link")).toBeNull();
  });

  it("offers no way back to the document from a seed that is refused", async () => {
    fakeServer();
    refuseSeed(409, "CONFLICT", [
      { path: "document", message: "not_confirmed" },
    ]);
    renderOrders(PATH);
    leaveDemo();
    expect(
      await screen.findByText("No order can be made from this document"),
    ).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("names the file in the footer and the Documents tab of a saved order, with no link", async () => {
    fakeServer();
    serveSource({
      mine: true,
      documentId: DOCUMENT_ID,
      fileName: FILE,
      confirmedAt: "2026-12-24T03:00:00.000Z",
      confirmedByYou: true,
    });
    const user = userEvent.setup();
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    leaveDemo();
    await waitFor(() => {
      expect(footer().getByText(`Made from ${FILE}`)).toBeVisible();
    });
    expect(footer().queryByRole("link")).toBeNull();
    await user.click(await screen.findByRole("tab", { name: /^Documents/ }));
    const panel = await screen.findByRole("tabpanel", { name: /^Documents/ });
    expect(within(panel).getByText(`Made from ${FILE}`)).toBeVisible();
    expect(within(panel).queryByRole("link")).toBeNull();
  });
});

describe("the footer link of a form started from a PO", () => {
  it("moves inside the app, so the unsaved form is not reloaded", async () => {
    const user = userEvent.setup();
    fakeServer();
    serveSeed();
    const { router } = renderOrders(PATH);
    await screen.findByRole("region", { name: "From the PO" });
    await user.click(
      await footer().findByRole("link", { name: `Made from ${FILE}` }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/upload");
    });
    expect(router.state.location.search).toBe(`?document=${DOCUMENT_ID}`);
  });
});

describe("after a save of a form started from a PO", () => {
  async function saveSeeded() {
    const user = userEvent.setup();
    const server = fakeServer();
    serveSeed();
    const view = renderOrders(PATH);
    await user.click(
      await screen.findByRole("button", {
        name: "Use customer C-0001 Quillon Harbour Traders",
      }),
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Use item I-0001 Norvale Wireless Mouse for line 1",
      }),
    );
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      saved(draftDetail()),
    );
    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => {
      expect(view.router.state.location.pathname).toBe(
        `/orders/${NEW_ORDER_NO}`,
      );
    });
    return view;
  }

  it("drops the seed from the cache, so a later visit shows the refusal and not the old form", async () => {
    const view = await saveSeeded();
    expect(
      view.client.getQueryData(getOrdersSeedQueryKey(DOCUMENT_ID)),
    ).toBeUndefined();
    // The server now refuses the seed, as it does for a document with an order.
    refuseSeed(409, "CONFLICT", [
      { path: "document", message: "order_made" },
      { path: "existingOrderNo", message: NEW_ORDER_NO },
    ]);
    await act(async () => {
      await view.router.navigate(PATH);
    });
    expect(
      await screen.findByText("An order was already made from this document"),
    ).toBeVisible();
    expect(screen.queryByRole("region", { name: "From the PO" })).toBeNull();
  });

  it("marks the document's own queries stale, so its page shows the order and no Reopen", async () => {
    const user = userEvent.setup();
    const server = fakeServer();
    serveSeed();
    const view = renderOrders(PATH);
    const keys = [
      getDocumentsFieldsQueryKey(DOCUMENT_ID),
      getDocumentsReadQueryKey(DOCUMENT_ID),
    ];
    for (const key of keys) {
      view.client.setQueryData(key, { data: { orderNo: null } });
      expect(view.client.getQueryState(key)?.isInvalidated).toBe(false);
    }
    await user.click(
      await screen.findByRole("button", {
        name: "Use customer C-0001 Quillon Harbour Traders",
      }),
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Use item I-0001 Norvale Wireless Mouse for line 1",
      }),
    );
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      saved(draftDetail()),
    );
    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => {
      for (const key of keys) {
        expect(view.client.getQueryState(key)?.isInvalidated).toBe(true);
      }
    });
  });
});
