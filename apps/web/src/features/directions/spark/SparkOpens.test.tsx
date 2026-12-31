import { render, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { MemoryRouter, useLocation } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { SparkMessage, SparkPlace } from "@orderpilot/shared";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import SparkPanel from "./SparkPanel";
import { placeAddress } from "./sparkPlaces";
import {
  foundPaper,
  loadSparkWords,
  openPanel,
  reduceMotion,
  result,
  serveSpark,
  signIn,
  thread,
} from "./sparkTestKit";

beforeAll(loadSparkWords);

beforeEach(() => {
  reduceMotion();
  signIn("SUPPORT");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const UPLOAD_ID = "22222222-2222-4222-8222-222222222222";
const START = "/directions/spectra/home";
const SEARCHED = "Spark searched, and opened no record for this answer.";
const LOOKED = "Spark looked at no record for this answer.";

function Address() {
  const { pathname, search } = useLocation();
  return <p data-testid="address">{`${pathname}${search}`}</p>;
}

/** The panel over a page that says where it is. */
function panelAt() {
  const view = render(
    <MemoryRouter initialEntries={[START]}>
      <Address />
      <SparkPanel open onOpenChange={vi.fn()} />
    </MemoryRouter>,
  );
  return () => view.getByTestId("address").textContent;
}

/** Asks one question and gives back the answered panel. */
async function answered(answer: Partial<SparkMessage>) {
  const text = answer.text ?? "Here it is.";
  serveSpark({
    ask: (question) =>
      HttpResponse.json(
        { data: result(question, { ...answer, text }) },
        { status: 201 },
      ),
  });
  const user = userEvent.setup();
  const address = panelAt();
  const dialog = await openPanel();
  await user.type(
    within(dialog).getByRole("textbox", { name: "Ask Spark" }),
    "Open it{Enter}",
  );
  await thread(dialog).findByText(text);
  return { user, address, dialog };
}

const ran = (tool: string) => ({ tool, status: "ran" as const });

describe("a button under an answer", () => {
  it.each<[SparkPlace, string, string]>([
    [{ place: "orders" }, "Open the Orders page", "/orders"],
    [{ place: "home" }, "Open the Home page", "/"],
    [{ place: "upload" }, "Open the Upload page", "/upload"],
    [
      { place: "exceptions" },
      "Open the Exceptions page",
      "/exceptions?state=OPEN",
    ],
    [{ place: "settings" }, "Open the Settings page", "/settings"],
    [
      { place: "settings", section: "appearance" },
      "Open Appearance in Settings",
      "/settings?section=appearance",
    ],
    [
      { place: "order", id: "SO-0001" },
      "Open order SO-0001",
      "/orders/SO-0001",
    ],
    [
      { place: "order", id: "SO-0001", tab: "checks" },
      "Open order SO-0001, Checks",
      "/orders/SO-0001?tab=checks",
    ],
    [
      { place: "order", id: "SO-0001", tab: "messages" },
      "Open order SO-0001, Messages",
      "/orders/SO-0001?tab=messages",
    ],
    [
      { place: "item", id: "I-0025" },
      "Open item I-0025",
      "/master-data/items/I-0025",
    ],
    [
      { place: "customer", id: "C-0001" },
      "Open customer C-0001",
      "/master-data/customers/C-0001",
    ],
    [
      { place: "vendor", id: "V-0001" },
      "Open vendor V-0001",
      "/master-data/vendors/V-0001",
    ],
    [
      { place: "document", id: UPLOAD_ID, name: "po.pdf" },
      "Open your upload po.pdf",
      `/upload?document=${UPLOAD_ID}`,
    ],
    [
      { place: "document", id: UPLOAD_ID, name: "po.pdf", page: 2 },
      "Open your upload po.pdf, page 2",
      `/upload?document=${UPLOAD_ID}&page=2`,
    ],
    [
      {
        place: "documents",
        find: {
          filters: { search: "Quillon", type: "PACKING_LIST" },
          matched: 12,
        },
      },
      "Open all 12 in Documents",
      "/documents?search=Quillon&type=PACKING_LIST",
    ],
  ])("names %o and leads to it", async (place, name, to) => {
    const { dialog } = await answered({ opens: [place] });
    const link = within(dialog).getByRole("link", { name });
    expect(link).toHaveAttribute("href", to);
    expect(placeAddress(place)).toBe(to);
  });

  it("moves nothing until the person presses it, by keyboard, with Spark still open", async () => {
    const { user, address, dialog } = await answered({
      opens: [{ place: "order", id: "SO-0001", tab: "checks" }],
      steps: [ran("offer_to_open")],
    });
    const link = within(dialog).getByRole("link", {
      name: "Open order SO-0001, Checks",
    });
    // The answer has arrived and nothing has moved, nor has the focus left the input.
    await waitFor(() => {
      expect(
        within(dialog).getByRole("textbox", { name: "Ask Spark" }),
      ).toHaveFocus();
    });
    expect(address()).toBe(START);
    link.focus();
    expect(link).toHaveFocus();
    expect(address()).toBe(START);
    await user.keyboard("{Enter}");
    expect(address()).toBe("/orders/SO-0001?tab=checks");
    expect(dialog).toBeVisible();
    expect(link).toHaveFocus();
  });

  it("is said aloud with what it opens", async () => {
    const { dialog } = await answered({
      opens: [{ place: "orders" }, { place: "customer", id: "C-0001" }],
    });
    const said = within(dialog)
      .getAllByRole("status")
      .map((region) => region.textContent)
      .join(" ");
    expect(said).toContain(
      "Spark answered: Here it is. Buttons under the answer: Open the Orders page; Open customer C-0001.",
    );
  });

  it("is said aloud after the papers it leads to", async () => {
    const { dialog } = await answered({
      sources: [foundPaper("a"), foundPaper("b")],
      opens: [{ place: "documents", find: { filters: {}, matched: 9 } }],
    });
    const said = within(dialog)
      .getAllByRole("status")
      .map((region) => region.textContent)
      .join(" ");
    expect(said).toContain(
      "Spark answered: Here it is. 2 documents are listed under the answer. Button under the answer: Open all 9 in Documents.",
    );
  });

  it("is a plain line where the session has no upload page", async () => {
    vi.stubEnv("DEV", false);
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), demo: false },
    });
    const { dialog } = await answered({ opens: [{ place: "upload" }] });
    const line =
      "Spark offered the Upload page, but it is not available in this sign-in, so there is no button.";
    expect(thread(dialog).getByText(line)).toBeVisible();
    expect(within(dialog).queryByRole("link", { name: /Upload/ })).toBeNull();
  });

  // An upload opens on the upload page, so it goes where that page goes.
  it("is a plain line for an upload where the session has no upload page", async () => {
    vi.stubEnv("DEV", false);
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), demo: false },
    });
    const { dialog } = await answered({
      opens: [{ place: "document", id: UPLOAD_ID, name: "po.pdf" }],
    });
    const line =
      "Spark offered your upload po.pdf, but it is not available in this sign-in, so there is no button.";
    expect(thread(dialog).getByText(line)).toBeVisible();
    expect(within(dialog).queryByRole("link", { name: /po\.pdf/ })).toBeNull();
  });

  it("is a plain line for a page the role may no longer open", async () => {
    // A stored answer can outlive the role that asked for it.
    signIn("WAREHOUSE");
    const { dialog } = await answered({ opens: [{ place: "roles" }] });
    expect(
      thread(dialog).getByText(
        "Spark offered the Roles page, but it is not available in this sign-in, so there is no button.",
      ),
    ).toBeVisible();
    expect(within(dialog).queryByRole("link", { name: /Roles/ })).toBeNull();
  });

  it("is a plain line for a section of Settings the role may not see", async () => {
    const { dialog } = await answered({
      opens: [
        { place: "settings", section: "health" },
        { place: "settings", section: "help" },
      ],
    });
    expect(
      thread(dialog).getByText(
        "Spark offered System health in Settings, but it is not available in this sign-in, so there is no button.",
      ),
    ).toBeVisible();
    expect(
      within(dialog).queryByRole("link", { name: /System health/ }),
    ).toBeNull();
    expect(
      within(dialog).getByRole("link", {
        name: "Open Help and words in Settings",
      }),
    ).toHaveAttribute("href", "/settings?section=help");
  });

  it("is a plain line for the messages of an order the role may read without them", async () => {
    signIn("WAREHOUSE");
    const { dialog } = await answered({
      opens: [
        { place: "order", id: "SO-0001", tab: "messages" },
        { place: "order", id: "SO-0001", tab: "checks" },
      ],
    });
    expect(
      thread(dialog).getByText(
        "Spark offered order SO-0001, Messages, but it is not available in this sign-in, so there is no button.",
      ),
    ).toBeVisible();
    expect(
      within(dialog)
        .getAllByRole("link", { name: /SO-0001/ })
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/orders/SO-0001?tab=checks"]);
  });

  it("passes axe beside the sources", async () => {
    const { dialog } = await answered({
      opens: [{ place: "orders" }],
      sources: [{ kind: "item", id: "I-0025", label: "Item I-0025" }],
    });
    expect(
      within(dialog).getByRole("list", { name: "Places Spark offered" }),
    ).toBeVisible();
    expect(within(dialog).getByText("Sources Spark looked at")).toBeVisible();
    expect(await axeViolations(dialog)).toEqual([]);
  });
});

describe("the line under an answer with no source", () => {
  it("says no record was looked at when no tool ran, whatever the text says", async () => {
    const { dialog } = await answered({
      text: "I searched every order and read the stock.",
      steps: [{ tool: "check_stock", status: "failed" }],
    });
    expect(thread(dialog).getByText(LOOKED)).toBeVisible();
    expect(thread(dialog).queryByText(SEARCHED)).toBeNull();
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it("says Spark searched when a tool ran and left no chip", async () => {
    const { dialog } = await answered({
      text: "Nothing of yours is here.",
      steps: [ran("find_documents")],
    });
    expect(thread(dialog).getByText(SEARCHED)).toBeVisible();
    expect(thread(dialog).queryByText(LOOKED)).toBeNull();
  });

  it("does not call a refused offer a search", async () => {
    const { user, dialog } = await answered({
      steps: [ran("offer_to_open")],
    });
    expect(thread(dialog).getByText(LOOKED)).toBeVisible();
    expect(thread(dialog).queryByText(SEARCHED)).toBeNull();
    await user.click(
      within(dialog).getByRole("button", { name: /Made 1 lookup/ }),
    );
    expect(thread(dialog).getByText("Checked what you may open")).toBeVisible();
  });

  it.each<[string, Partial<SparkMessage>]>([
    ["a place was offered", { opens: [{ place: "orders" }] }],
    [
      "there is a source",
      { sources: [{ kind: "item", id: "I-0025", label: "Item I-0025" }] },
    ],
  ])("is not there when %s", async (_case, answer) => {
    const { dialog } = await answered(answer);
    expect(thread(dialog).queryByText(LOOKED)).toBeNull();
    expect(thread(dialog).queryByText(SEARCHED)).toBeNull();
  });
});

describe("the suggestion to open a page", () => {
  it("asks for the orders page", async () => {
    signIn("WAREHOUSE");
    const calls = serveSpark();
    const user = userEvent.setup();
    panelAt();
    const dialog = await openPanel();
    await user.click(
      within(dialog).getByRole("button", { name: "Open the orders page" }),
    );
    await within(dialog).findByText("An answer.");
    expect(calls.asked.map((asked) => asked.question)).toEqual([
      "Open the orders page",
    ]);
  });
});
