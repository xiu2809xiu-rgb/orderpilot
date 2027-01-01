import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { draftKey, writeDraft } from "@/lib/draft-store";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import {
  answerWrite,
  draftDetail,
  fakeServer,
  NEW_ORDER_NO,
  refused,
  renderOrders,
  saved,
} from "./orderTestKit";
import { openPanel, offerButton, serveRevision } from "./revisionTestKit";
import { seededDefaults } from "./seededOrderValues";
import {
  DOCUMENT_ID,
  matchedLine,
  seedOf,
  serveSeed,
  serveSeeds,
} from "./seedTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces([
    "orders",
    "directions-orders",
    "directions-parts",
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

const PATH = `/orders/new?document=${DOCUMENT_ID}`;
type User = ReturnType<typeof userEvent.setup>;

const save = () => screen.getByRole("button", { name: /^Save$/ });
const useCustomer = () =>
  screen.findByRole("button", {
    name: "Use customer C-0001 Quillon Harbour Traders",
  });
const useItem = () =>
  screen.findByRole("button", {
    name: "Use item I-0001 Norvale Wireless Mouse for line 1",
  });

async function pickBoth(user: User) {
  await user.click(await useCustomer());
  await user.click(await useItem());
}

describe("a pick button on the panel", () => {
  it("sets the customer field, and the button says it is chosen", async () => {
    const user = userEvent.setup();
    fakeServer();
    serveSeed();
    renderOrders(PATH);
    await user.click(await useCustomer());
    expect(screen.getByRole("combobox", { name: /^Customer$/ })).toHaveValue(
      "C-0001  Quillon Harbour Traders",
    );
    const chosen = screen.getByRole("button", {
      name: "Chosen: customer C-0001 Quillon Harbour Traders",
    });
    expect(chosen).toHaveTextContent("Chosen");
    expect(chosen).toHaveAttribute("aria-disabled", "true");
    // Pressing it must not drop the keyboard focus.
    expect(chosen).toHaveFocus();
    // The other possible match stays a plain offer.
    expect(
      screen.getByRole("button", {
        name: "Use customer C-0002 Marlowe Bay Supplies",
      }),
    ).toBeEnabled();
  });

  it("sets a line's item, and the line's stock and unit arrive as after a pick in the grid", async () => {
    const user = userEvent.setup();
    fakeServer();
    serveSeed();
    renderOrders(PATH);
    await user.click(await useItem());
    expect(
      await screen.findByRole("combobox", { name: "Item, line 1" }),
    ).toHaveValue("I-0001  Norvale Wireless Mouse");
    // The stock poll writes the figure and the unit for the picked item.
    expect(await screen.findByText(/40 PCS available/)).toBeVisible();
  });
});

describe("the save of a form started from a PO", () => {
  it("sends the document with the version it was seeded at, and lands on the saved draft", async () => {
    const user = userEvent.setup();
    const server = fakeServer();
    serveSeed();
    const { router } = renderOrders(PATH);
    await pickBoth(user);
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      saved(draftDetail()),
    );
    await user.click(save());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orders/${NEW_ORDER_NO}`);
    });
    expect(server.requests.posts).toEqual([
      {
        customerNo: "C-0001",
        externalDocumentNo: "PO-IN-4807",
        orderDate: "2026-10-30",
        shipmentDate: "2026-11-16",
        prepaymentPercent: "100.00",
        lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "18.40" }],
        sourceDocument: { id: DOCUMENT_ID, version: 4, warningsChecked: [] },
      },
    ]);
  });

  it("offers Save only, with the PO number read-only", async () => {
    const user = userEvent.setup();
    fakeServer();
    serveSeed();
    renderOrders(PATH);
    const po = await screen.findByRole("textbox", { name: /PO number/ });
    expect(po).toHaveAttribute("readonly");
    expect(po).not.toHaveAttribute("aria-required");
    await user.type(po, "X");
    expect(po).toHaveValue("PO-IN-4807");
    expect(
      screen.getByText(
        "It comes from the confirmed PO and cannot be changed here.",
      ),
    ).toBeVisible();
    expect(save()).toBeVisible();
    expect(screen.queryByRole("button", { name: /Save and new/ })).toBeNull();
  });

  it("can be saved as it was seeded, when nothing was typed", async () => {
    const user = userEvent.setup();
    const server = fakeServer();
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
    await screen.findByRole("region", { name: "From the PO" });
    expect(
      await screen.findByRole("combobox", { name: "Item, line 1" }),
    ).toHaveValue("I-0001  Norvale Wireless Mouse");
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      saved(draftDetail()),
    );
    await user.click(save());
    await waitFor(() => {
      expect(server.requests.posts).toHaveLength(1);
    });
    expect(server.requests.posts[0]).toMatchObject({
      customerNo: "C-0001",
      sourceDocument: { id: DOCUMENT_ID, version: 4, warningsChecked: [] },
    });
  });
});

describe("the warnings of the document", () => {
  const warned = () =>
    seedOf({
      document: {
        ...seedOf().document,
        warnings: ["lines_do_not_add_up"],
      },
    });

  it("refuses the save until the box is ticked, with a message beside the box", async () => {
    const user = userEvent.setup();
    const server = fakeServer();
    serveSeed(warned());
    renderOrders(PATH);
    await pickBoth(user);
    expect(
      screen.getByText("The lines do not add up to the total."),
    ).toBeVisible();
    await user.click(save());
    const box = screen.getByRole("checkbox", {
      name: "I have checked the lines against the PO",
    });
    await waitFor(() => {
      expect(box).toHaveAttribute("aria-invalid", "true");
    });
    expect(
      within(screen.getByRole("region", { name: "From the PO" })).getByText(
        "Tick that you checked the lines against the PO, then save again.",
      ),
    ).toBeVisible();
    expect(server.requests.posts).toEqual([]);

    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      saved(draftDetail()),
    );
    await user.click(box);
    expect(box).not.toHaveAttribute("aria-invalid");
    await user.click(save());
    await waitFor(() => {
      expect(server.requests.posts).toHaveLength(1);
    });
    expect(server.requests.posts[0]).toMatchObject({
      sourceDocument: {
        id: DOCUMENT_ID,
        version: 4,
        warningsChecked: ["lines_do_not_add_up"],
      },
    });
  });

  it("draws no box when the document holds no warning", async () => {
    fakeServer();
    serveSeed();
    renderOrders(PATH);
    await screen.findByRole("region", { name: "From the PO" });
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("what a refused save says", () => {
  async function refuseWith(
    details: { path: string; message: string }[],
    status = 409,
    code = "CONFLICT",
  ) {
    const user = userEvent.setup();
    const server = fakeServer();
    serveSeed();
    renderOrders(PATH);
    await pickBoth(user);
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      refused(status, code, details, "A fixed sentence.", "trace-save-3"),
    );
    await user.click(save());
    return user;
  }

  it("links to the order that was already made, in words", async () => {
    await refuseWith([
      { path: "document", message: "order_made" },
      { path: "existingOrderNo", message: "SO-20261224-0009" },
    ]);
    // The form's error says what was refused, and the notice what to do.
    expect(
      await screen.findByText("An order was already made from this document."),
    ).toBeVisible();
    expect(screen.getByText("Open that order to carry on.")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open order SO-20261224-0009" }),
    ).toHaveAttribute("href", "/orders/SO-20261224-0009");
    expect(screen.queryByText("order_made")).toBeNull();
    expect(
      within(screen.getByRole("region", { name: "From the PO" })).getByRole(
        "alert",
      ),
    ).toHaveTextContent("Open that order to carry on.");
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("links to the order made from the same file", async () => {
    await refuseWith([
      { path: "document", message: "file_ordered" },
      { path: "existingOrderNo", message: "SO-20261224-0010" },
    ]);
    expect(
      await screen.findByRole("link", { name: "Open order SO-20261224-0010" }),
    ).toBeVisible();
    expect(screen.queryByText("file_ordered")).toBeNull();
  });

  it("offers to load the PO again when it changed, and the next save carries the new version", async () => {
    const user = userEvent.setup();
    const server = fakeServer();
    const seen = serveSeeds(seedOf(), {
      ...seedOf(),
      document: { ...seedOf().document, version: 5 },
    });
    renderOrders(PATH);
    await pickBoth(user);
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      refused(409, "CONFLICT", [{ path: "document", message: "stale" }]),
    );
    await user.click(save());
    expect(seen.asked).toBe(1);
    await user.click(
      await screen.findByRole("button", { name: "Load the PO again" }),
    );
    await waitFor(() => {
      expect(seen.asked).toBe(2);
    });
    // The form was drawn again from the new seed: nothing is picked now.
    expect(
      await screen.findByRole("button", {
        name: "Use customer C-0001 Quillon Harbour Traders",
      }),
    ).toBeEnabled();
    await pickBoth(user);
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      saved(draftDetail()),
    );
    await user.click(save());
    await waitFor(() => {
      expect(server.requests.posts).toHaveLength(2);
    });
    expect(server.requests.posts[1]).toMatchObject({
      sourceDocument: { id: DOCUMENT_ID, version: 5 },
    });
  });

  it("marks the PO field when it differs from the confirmed one", async () => {
    await refuseWith(
      [
        { path: "externalDocumentNo", message: "x" },
        { path: "document", message: "po_number_differs" },
      ],
      400,
      "VALIDATION_FAILED",
    );
    expect(
      await screen.findByText(
        "The PO number must be the one on the confirmed PO.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("textbox", { name: /PO number/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.queryByText("po_number_differs")).toBeNull();
  });

  it("marks the box when the server wants the warnings checked", async () => {
    const user = userEvent.setup();
    const server = fakeServer();
    serveSeed(
      seedOf({
        document: { ...seedOf().document, warnings: ["other"] },
      }),
    );
    renderOrders(PATH);
    await pickBoth(user);
    await user.click(
      screen.getByRole("checkbox", {
        name: "I have checked the lines against the PO",
      }),
    );
    answerWrite(
      "post",
      "*/api/v1/orders",
      server.requests.posts,
      refused(400, "VALIDATION_FAILED", [
        { path: "sourceDocument.warningsChecked", message: "x" },
        { path: "document", message: "warnings_not_checked" },
      ]),
    );
    await user.click(save());
    await waitFor(() => {
      expect(
        screen.getByRole("checkbox", {
          name: "I have checked the lines against the PO",
        }),
      ).toHaveAttribute("aria-invalid", "true");
    });
  });

  it.each([
    ["not_confirmed", /not confirmed any more/],
    ["not_a_customer_po", /is not a customer PO/],
    ["currency_not_usd", /not in USD, and orders are held in USD/],
  ])("says %s in words and never shows the code", async (code, words) => {
    await refuseWith([{ path: "document", message: code }]);
    expect((await screen.findAllByText(words)).length).toBeGreaterThan(0);
    expect(screen.queryByText(code)).toBeNull();
  });

  it("says the document is gone when the save is a 404", async () => {
    await refuseWith([], 404, "NOT_FOUND");
    expect(
      (await screen.findAllByText(/The document is not there any more/)).length,
    ).toBeGreaterThan(0);
  });

  it("keeps the old duplicate notice for a repeated PO number with no document in it", async () => {
    const user = userEvent.setup();
    serveRevision();
    serveSeed();
    renderOrders(PATH);
    await pickBoth(user);
    await user.click(save());
    expect(await offerButton()).toBeVisible();
    // No document refusal is routed to the notice of a seeded save.
    expect(screen.queryByText("Open that order to carry on.")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Load the PO again" }),
    ).toBeNull();
    expect(screen.queryByText(/Confirm the document again/)).toBeNull();
    expect(screen.queryByText(/Go back to your documents/)).toBeNull();
  });
});

describe("the body kept for a revision of the PO", () => {
  it("has no sourceDocument, though the create had one", async () => {
    const user = userEvent.setup();
    const kit = serveRevision();
    serveSeed();
    renderOrders(PATH);
    await pickBoth(user);
    await user.click(save());
    await openPanel(user);
    expect(kit.requests.creates[0]).toHaveProperty("sourceDocument");
    expect(kit.requests.previews).toHaveLength(1);
    expect(kit.requests.previews[0]).not.toHaveProperty("sourceDocument");
  });
});

describe("the draft of a seeded form", () => {
  const viewer = sessionFor("SUPPORT").user.id;
  const key = draftKey(viewer, `order.new.document.${DOCUMENT_ID}`);

  function store(version: number, po: string) {
    const values = {
      ...seededDefaults(seedOf(), "2026-12-24"),
      externalDocumentNo: po,
    };
    writeDraft(key, {
      version,
      savedAt: new Date().toISOString(),
      values: values,
    });
  }

  it("is kept under the document's key with the document's version", async () => {
    const user = userEvent.setup();
    fakeServer();
    serveSeed();
    renderOrders(PATH);
    await user.click(await useCustomer());
    await waitFor(() => {
      expect(localStorage.getItem(key)).not.toBeNull();
    });
    const stored = JSON.parse(localStorage.getItem(key) ?? "{}") as {
      version: number;
    };
    expect(stored.version).toBe(4);
    // A plain new order has its own key, untouched.
    expect(localStorage.getItem(draftKey(viewer, "order.new"))).toBeNull();
  });

  it("never covers the seed when it was typed against another version of the document", async () => {
    fakeServer();
    serveSeed();
    store(3, "PO-OLD-0001");
    renderOrders(PATH);
    expect(
      await screen.findByRole("textbox", { name: /PO number/ }),
    ).toHaveValue("PO-IN-4807");
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("comes back when it was typed against this version", async () => {
    fakeServer();
    serveSeed();
    store(4, "PO-SAME-0002");
    renderOrders(PATH);
    expect(
      await screen.findByRole("textbox", { name: /PO number/ }),
    ).toHaveValue("PO-SAME-0002");
  });
});
