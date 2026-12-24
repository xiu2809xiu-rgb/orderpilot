import { screen, within } from "@testing-library/react";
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
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import {
  loadNamespaces,
  nth,
  renderAt,
  SPECS,
  stubApi,
  type OrderSpec,
} from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";

const NO = "SO-20261224-0003";
const DOCUMENT = "0192b2b0-0000-7000-8000-000000000a01";
const TYPED: OrderSpec = {
  ...nth(SPECS, 1),
  orderNo: NO,
  entered: "submitted",
  orderedDaysAgo: 2,
};

const CONFIRMED_AT = "2026-12-24T03:00:00.000Z";
const MINE = {
  mine: true,
  documentId: DOCUMENT,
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

async function openDocumentsTab(source: unknown) {
  stubApi({ specs: [TYPED], source });
  const user = userEvent.setup();
  renderAt(<OrderPage orderNo={NO} />, `/orders/${NO}`);
  await user.click(await screen.findByRole("tab", { name: /^Documents/ }));
  return screen.findByRole("tabpanel", { name: /^Documents/ });
}

beforeAll(loadNamespaces);
beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the Documents tab of an order made from a confirmed PO", () => {
  it("names the file and links back to it for the person who uploaded it", async () => {
    const panel = await openDocumentsTab(MINE);
    const link = await within(panel).findByRole("link", {
      name: "Made from po-boxed-so-0102.pdf",
    });
    expect(link).toHaveAttribute("href", `/upload?document=${DOCUMENT}`);
    expect(within(panel).getByText(/^You confirmed it, /)).toBeVisible();
    // The sentence that no file is stored is gone.
    expect(
      screen.queryByText("No PO file is stored for an order typed in here."),
    ).toBeNull();
  });

  it("names the file with no link where the document page is not open", async () => {
    vi.stubEnv("DEV", false);
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), demo: false },
    });
    const panel = await openDocumentsTab(MINE);
    expect(
      await within(panel).findByText("Made from po-boxed-so-0102.pdf"),
    ).toBeVisible();
    expect(within(panel).queryByRole("link")).toBeNull();
  });

  it("says only that it was made from a customer PO for anyone else, with no link and no name", async () => {
    const panel = await openDocumentsTab(NOT_MINE);
    expect(
      await within(panel).findByText("Made from a customer PO"),
    ).toBeVisible();
    expect(within(panel).queryByRole("link")).toBeNull();
    expect(within(panel).queryByText(/po-boxed/)).toBeNull();
    expect(within(panel).getByText(/^Confirmed /)).toBeVisible();
    expect(within(panel).queryByText(/You confirmed/)).toBeNull();
  });

  it("keeps the sentence for an order typed in here", async () => {
    const panel = await openDocumentsTab(null);
    expect(
      await within(panel).findByText(
        "No PO file is stored for an order typed in here.",
      ),
    ).toBeVisible();
    expect(within(panel).queryByText(/Made from/)).toBeNull();
  });
});
