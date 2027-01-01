import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { differences } from "@/features/directions/screens/order/versions/versionsTestKit";
import { getOrdersOneQueryKey } from "@/lib/api/generated/endpoints/orders/orders";
import { axeViolations } from "@/test/axe";
import {
  compareButton,
  compareQuantity,
  loadRevisedPo,
  quantity,
  renderRevisedPo,
  typeQuantity,
} from "./revisedPoTestKit";
import {
  answerConfirm,
  EXISTING,
  HttpResponse,
  maskedPreviewOf,
  previewOf,
  serveRevision,
  submittedOrder,
} from "./revisionTestKit";
import { maskedPrice, refused } from "./orderTestKit";

// A revised PO is the order's next PO version: a person opens the order's own
// values, types what the new PO says differently, sees what that changes, and
// confirms it.

beforeAll(loadRevisedPo);
beforeEach(() => {
  localStorage.clear();
});

const drafts = () =>
  Object.keys(localStorage).filter((key) => key.includes(".revised"));
const confirmButton = (version = 2) =>
  screen.getByRole("button", { name: `Confirm PO version ${String(version)}` });
const saved = (poVersionNo = 2) =>
  HttpResponse.json(
    {
      data: {
        poVersionNo,
        supersedesPoVersionNo: poVersionNo - 1,
        differences: differences(),
        order: submittedOrder({ poVersionNo, version: 5 }),
      },
    },
    { status: 201 },
  );

describe("the form of a revised PO", () => {
  it("opens with the order's own values, under the order's number", async () => {
    serveRevision();
    renderRevisedPo();
    expect(await quantity()).toHaveValue("2");
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: `Revised PO for ${EXISTING}`,
      }),
    ).toBeVisible();
    expect(screen.getByText("PO version 2, not saved")).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: /Unit price, line 1/ }),
    ).toHaveValue("18.40");
    expect(screen.getByRole("textbox", { name: /Prepayment/ })).toHaveValue(
      "30.00",
    );
    expect(screen.getByRole("link", { name: EXISTING })).toHaveAttribute(
      "href",
      `/orders/${EXISTING}`,
    );
  });

  it("keeps the customer and the PO number of the order", async () => {
    serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    await quantity();
    const po = screen.getByRole("textbox", { name: /PO number/ });
    await user.type(po, "Z");
    expect(po).toHaveValue("PO-7731");
    expect(po).toHaveAccessibleDescription(
      "A PO with another number is a new order.",
    );
    const customer = screen.getByRole("textbox", { name: "Customer" });
    await user.type(customer, "Z");
    expect(customer).toHaveValue("C-0001  Quillon Harbour Traders");
    expect(customer).not.toHaveAccessibleDescription();
  });

  it("has nothing to compare until something differs, and says so", async () => {
    const { requests } = serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    await quantity();
    const button = await compareButton();
    expect(button).toHaveAccessibleDescription(
      "Change something first: so far this is PO version 1.",
    );
    await user.click(button);
    expect(requests.previews).toEqual([]);
    await typeQuantity(user, "5");
    expect(await compareButton()).not.toHaveAccessibleDescription(
      /Change something first/,
    );
  });
});

describe("what a revised PO changes", () => {
  it("is shown before anything is saved, with focus on its heading", async () => {
    const { requests } = serveRevision();
    const user = userEvent.setup();
    const { container } = renderRevisedPo();
    const panel = await compareQuantity(user);
    expect(
      within(panel).getByRole("heading", {
        name: "What changes with PO version 2",
      }),
    ).toHaveFocus();
    expect(panel).toHaveTextContent("Nothing is saved until you confirm.");
    expect(within(panel).getByText("2 to 5")).toBeVisible();
    expect(requests.previews).toHaveLength(1);
    expect(requests.previews[0]).toMatchObject({
      customerNo: "C-0001",
      externalDocumentNo: "PO-7731",
      orderDate: "2026-11-08",
      shipmentDate: "2026-12-01",
      prepaymentPercent: "30.00",
      lines: [{ itemNo: "I-0001", quantity: "5", unitPrice: "18.40" }],
    });
    expect(requests.confirms).toEqual([]);
    // One thing to press, and nothing to type in, while it is open.
    expect(
      screen.queryByRole("button", { name: "See what changes" }),
    ).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "Quantity, line 1" }),
    ).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is told without what the person knows already", async () => {
    serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    const panel = await compareQuantity(user);
    // They came from this order, and typed over its own dates.
    expect(panel).not.toHaveTextContent(`${EXISTING} now:`);
    expect(panel).not.toHaveTextContent("starts with today's date");
    expect(screen.queryByRole("button", { name: "Not a revision" })).toBeNull();
  });

  it("is confirmed as the order's next PO version, which leads to its versions", async () => {
    const { requests } = serveRevision();
    answerConfirm(requests, saved);
    const user = userEvent.setup();
    const { router } = renderRevisedPo();
    await compareQuantity(user);
    await user.click(confirmButton());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orders/${EXISTING}`);
    });
    expect(router.state.location.search).toBe("?tab=versions");
    expect(requests.confirms).toEqual([
      { ...requests.previews[0], confirmed: true, expectedPoVersionNo: 1 },
    ]);
    // What was typed is saved now, so none of it comes back.
    expect(drafts()).toEqual([]);
  });

  it.each([
    [
      "the button",
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole("button", { name: "Keep editing" })),
    ],
    [
      "Escape",
      (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}"),
    ],
  ])("goes away with %s, and the form is as it was typed", async (_, close) => {
    const { requests } = serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    await compareQuantity(user);
    await close(user);
    const button = await compareButton();
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
    expect(await quantity()).toHaveValue("5");
    expect(requests.confirms).toEqual([]);
  });

  it("is worked out anew after another change", async () => {
    const { requests } = serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    await compareQuantity(user);
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    const panel = await compareQuantity(user, "7");
    expect(panel).toBeVisible();
    expect(requests.previews.map((body) => body.lines[0]?.quantity)).toEqual([
      "5",
      "7",
    ]);
  });

  it("can be asked for twice without a change between", async () => {
    const { requests } = serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    await compareQuantity(user);
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    await user.click(await compareButton());
    expect(
      await screen.findByRole("region", { name: /^What changes with/ }),
    ).toBeVisible();
    expect(requests.previews).toHaveLength(2);
  });

  it("names a PO version that somebody else confirmed in the meantime", async () => {
    const { requests } = serveRevision({
      differences: (body) =>
        previewOf(body, submittedOrder(), {
          fromPoVersionNo: 2,
          toPoVersionNo: 3,
        }),
    });
    answerConfirm(requests, () => saved(3));
    const user = userEvent.setup();
    const { client } = renderRevisedPo();
    await quantity();
    act(() => {
      client.setQueryData(getOrdersOneQueryKey(EXISTING), {
        data: submittedOrder({ poVersionNo: 2, version: 5 }),
      });
    });
    expect(await screen.findByText("PO version 3, not saved")).toBeVisible();
    const panel = await compareQuantity(user);
    expect(panel).toHaveTextContent(
      "PO version 2 was confirmed after you opened this page. What it changed shows here too. Nothing is saved until you confirm.",
    );
    await user.click(confirmButton(3));
    await waitFor(() => {
      expect(requests.confirms).toHaveLength(1);
    });
    expect(requests.confirms[0]).toMatchObject({ expectedPoVersionNo: 2 });
  });

  it("says nothing of that when the order has not moved", async () => {
    serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    expect(await compareQuantity(user)).not.toHaveTextContent(
      "was confirmed after you opened",
    );
  });

  it("says why the order does not take it, and leaves the form to go on with", async () => {
    const { requests } = serveRevision();
    answerConfirm(
      requests,
      refused(
        409,
        "CONFLICT",
        null,
        "The PI has gone out. Reverse and reissue it before confirming a new PO version.",
      ),
    );
    const user = userEvent.setup();
    const { router } = renderRevisedPo();
    const panel = await compareQuantity(user);
    await user.click(confirmButton());
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "The PI has gone out.",
    );
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(await quantity()).toHaveValue("5");
    expect(router.state.location.pathname).toBe(
      `/orders/${EXISTING}/revised-po`,
    );
  });

  it("names no price to a role that sees none, and sends none", async () => {
    const stored = submittedOrder();
    const [line] = stored.lines;
    if (!line) throw new Error("no line");
    const { requests } = serveRevision({
      masked: true,
      stored: {
        ...stored,
        amount: { ...maskedPrice, field: "order.amount" },
        lines: [{ ...line, unitPrice: maskedPrice, lineAmount: maskedPrice }],
      },
      differences: (body) => maskedPreviewOf(body),
    });
    const user = userEvent.setup();
    const { container } = renderRevisedPo();
    await compareQuantity(user);
    expect(container).not.toHaveTextContent("18.40");
    expect(JSON.stringify(requests.previews)).not.toContain("18.4");
  });
});

describe("what was typed of a revised PO", () => {
  it("comes back on the next visit", async () => {
    serveRevision();
    const user = userEvent.setup();
    const first = renderRevisedPo();
    await typeQuantity(user, "5");
    await waitFor(() => {
      expect(drafts()).toHaveLength(1);
    });
    first.unmount();
    renderRevisedPo();
    await waitFor(async () => {
      expect(await quantity()).toHaveValue("5");
    });
    expect(screen.getByText(/^Draft restored\./)).toBeVisible();
  });

  it("does not come back over another PO version", async () => {
    const { api } = serveRevision();
    const user = userEvent.setup();
    const first = renderRevisedPo();
    await typeQuantity(user, "5");
    await waitFor(() => {
      expect(drafts()).toHaveLength(1);
    });
    first.unmount();
    api.stored = submittedOrder({ poVersionNo: 2, version: 5 });
    renderRevisedPo();
    expect(await quantity()).toHaveValue("2");
    expect(screen.queryByText(/^Draft restored\./)).toBeNull();
  });
});
