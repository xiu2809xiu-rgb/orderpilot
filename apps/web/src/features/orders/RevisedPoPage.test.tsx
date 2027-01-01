import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SalesOrderDetail } from "@orderpilot/shared";
import { takeConfirmedFocus } from "@/features/directions/screens/order/versions/confirmedFocus";
import { differences } from "@/features/directions/screens/order/versions/versionsTestKit";
import { getOrdersOneQueryKey } from "@/lib/api/generated/endpoints/orders/orders";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import {
  compare,
  compareButton,
  compareQuantity,
  loadRevisedPo,
  ORDER_PAGE,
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
  // A confirmation leaves a mark for the next page, which no page took here.
  takeConfirmedFocus(EXISTING);
});

const PRICE_HINT = /The price comes from the customer's PO\./;
const ZERO_TOTAL = "The total of this PO is 0.00.";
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

/** The order as the server gives it to a role that sees no price. */
function withoutPrices(): SalesOrderDetail {
  const order = submittedOrder();
  return {
    ...order,
    amount: { ...maskedPrice, field: "order.amount" },
    lines: order.lines.map((line) => ({
      ...line,
      unitPrice: maskedPrice,
      lineAmount: maskedPrice,
    })),
  };
}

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
    expect(screen.getByText("Not saved yet")).toBeVisible();
    expect(
      screen.getByText(
        "Change what the new PO says differently, then compare.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("form", { name: "Revised PO" })).toBeVisible();
    for (const name of ["Order header", "Lines"]) {
      expect(screen.getByRole("heading", { name })).toBeVisible();
    }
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
    // The lines say what the stock is and what the prices mean, as a new order's do.
    expect(screen.getByText(/40 PCS available/)).toBeVisible();
    expect(screen.getByText(PRICE_HINT)).toBeVisible();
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

  it("marks as needed only what a person can type", async () => {
    serveRevision();
    renderRevisedPo();
    await quantity();
    const field = (name: string | RegExp) =>
      screen.getByRole("textbox", { name });
    expect(field("Customer")).not.toHaveAttribute("aria-required");
    expect(field(/PO number/)).not.toHaveAttribute("aria-required");
    expect(field(/Prepayment/)).toHaveAttribute("aria-required", "true");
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
    const prepayment = screen.getByRole("textbox", { name: /Prepayment/ });
    await user.type(prepayment, "9");
    expect(prepayment).toHaveValue("30.00");
    // Nothing went wrong, so there is no way out to the order, and no warning.
    expect(within(panel).queryByRole("link")).toBeNull();
    expect(panel).not.toHaveTextContent(ZERO_TOTAL);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is told without what the person knows already", async () => {
    serveRevision({
      stored: submittedOrder({
        workflowStatus: "On hold",
        workflowOwnerRole: "SUPPORT",
      }),
    });
    const user = userEvent.setup();
    renderRevisedPo();
    await quantity();
    const prepayment = screen.getByRole("textbox", { name: /Prepayment/ });
    await user.clear(prepayment);
    await user.type(prepayment, "50");
    const panel = await compareQuantity(user);
    expect(panel).toHaveTextContent("30.00% to 50.00%");
    // They came from this order, and typed over its own dates.
    expect(panel).not.toHaveTextContent(`${EXISTING} now:`);
    expect(panel).not.toHaveTextContent("This order is at On hold.");
    expect(panel).not.toHaveTextContent("starts with today's date");
    expect(
      screen.queryByRole("button", {
        name: "Keep the order's dates and prepayment",
      }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Not a revision" })).toBeNull();
    expect(panel).toHaveTextContent(
      "The order goes to the stock check, and PO version 1 stays readable.",
    );
  });

  it("says when it would reach no team", async () => {
    serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    expect(await compareQuantity(user)).toHaveTextContent(
      "No team has a task for this order, so confirming tells nobody.",
    );
  });

  it("is worked out without an empty line that stands at the end", async () => {
    const { requests } = serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    await typeQuantity(user, "5");
    await user.click(screen.getByRole("button", { name: "Add line" }));
    await compare(user);
    expect(requests.previews.at(-1)?.lines).toHaveLength(1);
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
    // Back leads to where they came from, and not to the form again.
    expect(router.state.historyAction).toBe("REPLACE");
    expect(takeConfirmedFocus(EXISTING)).toBe(true);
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
    renderRevisedPo();
    const panel = await compareQuantity(user);
    expect(panel).toHaveTextContent(
      "PO version 2 was confirmed after you began. What it changed shows here too. Nothing is saved until you confirm.",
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
      "was confirmed after you",
    );
    expect(screen.queryByText(/was confirmed after you/)).toBeNull();
  });

  it("says that changed descriptions are saved too, which the comparison leaves out", async () => {
    const DESCRIPTIONS =
      "Descriptions you changed are saved too. They are not compared here.";
    serveRevision();
    const user = userEvent.setup();
    renderRevisedPo();
    expect(await compareQuantity(user)).not.toHaveTextContent(DESCRIPTIONS);
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    await user.type(
      await screen.findByRole("textbox", { name: "Description, line 1" }),
      ", black",
    );
    expect(await compare(user)).toHaveTextContent(DESCRIPTIONS);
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
    // It went nowhere, so the panel no longer says where the order goes.
    expect(panel).not.toHaveTextContent("You cannot undo this.");
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(await quantity()).toHaveValue("5");
    expect(router.state.location.pathname).toBe(
      `/orders/${EXISTING}/revised-po`,
    );
  });

  const ELSEWHERE = "/orders/SO-20261108-0009";
  /** Presses Confirm and goes on to another page before the answer comes, which is `reply`. */
  async function confirmedAndGone(reply: () => Response) {
    const { requests } = serveRevision();
    const answer = held();
    answerConfirm(requests, async () => {
      await answer.promise;
      return reply();
    });
    const user = userEvent.setup();
    const { router } = renderRevisedPo();
    await compareQuantity(user);
    await user.click(confirmButton());
    await waitFor(() => {
      expect(requests.confirms).toHaveLength(1);
    });
    await act(() => router.navigate(ELSEWHERE));
    await user.click(
      await screen.findByRole("button", { name: "Leave this page" }),
    );
    expect(await screen.findByText(ORDER_PAGE)).toBeVisible();
    // Typed, and not yet saved when they left.
    expect(drafts()).toHaveLength(1);
    answer.release();
    return router;
  }

  it("leaves somebody who has gone on to another page where they are, and tells them", async () => {
    const router = await confirmedAndGone(saved);
    expect(
      await screen.findByText(`PO version 2 saved on ${EXISTING}`),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(ELSEWHERE);
    expect(takeConfirmedFocus(EXISTING)).toBe(false);
    // It is saved now, so none of it comes back.
    expect(drafts()).toEqual([]);
  });

  it.each([
    [
      "was not saved",
      refused(409, "CONFLICT", null, "The PI has gone out."),
      [`PO version 2 was not saved on ${EXISTING}`, "The PI has gone out."],
    ],
    [
      "may be saved",
      () => HttpResponse.error(),
      [
        "We could not confirm the result",
        "PO version 2 may have been saved. Open the order to see which.",
      ],
    ],
  ])("tells somebody who has gone on that it %s", async (_, reply, words) => {
    const router = await confirmedAndGone(reply);
    for (const text of words) {
      expect(await screen.findByText(text)).toBeVisible();
    }
    expect(
      screen.getByRole("link", { name: `Open ${EXISTING}` }),
    ).toHaveAttribute("href", `/orders/${EXISTING}`);
    expect(router.state.location.pathname).toBe(ELSEWHERE);
    // What they typed is still there for the next visit.
    expect(drafts()).toHaveLength(1);
  });

  it("gives nothing of the answer to somebody else who signed in over the page", async () => {
    const { api, requests } = serveRevision();
    const answer = held();
    let answered = false;
    answerConfirm(requests, async () => {
      await answer.promise;
      answered = true;
      return saved();
    });
    const user = userEvent.setup();
    const { client, router } = renderRevisedPo();
    await compareQuantity(user);
    await user.click(confirmButton());
    await waitFor(() => {
      expect(requests.confirms).toHaveLength(1);
    });
    api.stored = withoutPrices();
    act(() => {
      useSessionStore.setState({ session: sessionFor("WAREHOUSE") });
      client.clear();
    });
    answer.release();
    await waitFor(() => {
      expect(answered).toBe(true);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    // The order in the answer shows prices, and this person may see none.
    expect(
      JSON.stringify(client.getQueryData(getOrdersOneQueryKey(EXISTING)) ?? ""),
    ).not.toContain("18.40");
    expect(screen.queryByText(/^PO version 2 saved/)).toBeNull();
    expect(router.state.location.search).toBe("");
    // What the first person typed is saved, so it does not come back to them.
    expect(drafts()).toEqual([]);
  });

  it("tells somebody else who signed in and went on nothing of a refusal", async () => {
    const { requests } = serveRevision();
    const answer = held();
    let answered = false;
    answerConfirm(requests, async () => {
      await answer.promise;
      answered = true;
      return refused(409, "CONFLICT", null, "The PI has gone out.")();
    });
    const user = userEvent.setup();
    const { router } = renderRevisedPo();
    await compareQuantity(user);
    await user.click(confirmButton());
    await waitFor(() => {
      expect(requests.confirms).toHaveLength(1);
    });
    act(() => {
      useSessionStore.setState({ session: sessionFor("WAREHOUSE") });
    });
    await act(() => router.navigate(ELSEWHERE));
    expect(await screen.findByText(ORDER_PAGE)).toBeVisible();
    answer.release();
    await waitFor(() => {
      expect(answered).toBe(true);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByText(/was not saved/)).toBeNull();
    expect(screen.queryByText("The PI has gone out.")).toBeNull();
  });

  it("names no price to a role that sees none, and sends none", async () => {
    const { requests, orderReads } = serveRevision({
      masked: true,
      stored: withoutPrices(),
      differences: (body) => maskedPreviewOf(body),
    });
    const user = userEvent.setup();
    const { container } = renderRevisedPo();
    await quantity();
    expect(screen.queryByRole("textbox", { name: /Unit price/ })).toBeNull();
    expect(screen.queryByText(PRICE_HINT)).toBeNull();
    expect(orderReads.lastPriceReads).toBe(0);
    const panel = await compareQuantity(user);
    expect(container).not.toHaveTextContent("18.40");
    // A total that is hidden is not a total of nothing.
    expect(panel).not.toHaveTextContent(ZERO_TOTAL);
    expect(requests.previews).toHaveLength(1);
    expect(JSON.stringify(requests.previews)).not.toContain("unitPrice");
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

  /** Types a quantity over PO version 1 and leaves; by the next visit somebody else has confirmed PO version 2, with 3. */
  async function typedOverTheFirst() {
    const served = serveRevision({
      differences: (body) =>
        previewOf(body, served.api.stored, {
          fromPoVersionNo: 2,
          toPoVersionNo: 3,
        }),
    });
    const user = userEvent.setup();
    const first = renderRevisedPo();
    await typeQuantity(user, "5");
    await waitFor(() => {
      expect(drafts()).toHaveLength(1);
    });
    first.unmount();
    const now = submittedOrder({ poVersionNo: 2, version: 5 });
    const [line] = now.lines;
    if (!line) throw new Error("no line");
    served.api.stored = { ...now, lines: [{ ...line, quantity: "3.000" }] };
    renderRevisedPo();
    return { user, ...served };
  }
  const SINCE =
    "PO version 2 was confirmed after you typed this. What you typed is compared with it now.";

  it("comes back over a PO version that somebody else confirmed since, and the page says so", async () => {
    const { user, requests } = await typedOverTheFirst();
    await waitFor(async () => {
      expect(await quantity()).toHaveValue("5");
    });
    expect(screen.getByText(/^Draft restored\./)).toBeVisible();
    expect(screen.getByText(SINCE).closest('[role="status"]')).toBeVisible();
    answerConfirm(requests, () => saved(3));
    const panel = await compare(user);
    expect(panel).toHaveTextContent(
      "PO version 2 was confirmed after you began. What it changed shows here too.",
    );
    // The panel says it now, so the line above it is not needed.
    expect(screen.queryByText(SINCE)).toBeNull();
    await user.click(confirmButton(3));
    await waitFor(() => {
      expect(requests.confirms).toHaveLength(1);
    });
    expect(requests.confirms[0]).toMatchObject({ expectedPoVersionNo: 2 });
    expect(requests.confirms[0]).not.toHaveProperty("version");
  });

  it("comes back with each line over a PO version that has fewer, and can be compared", async () => {
    const whole = submittedOrder();
    const [line] = whole.lines;
    if (!line) throw new Error("no line");
    const { api, requests } = serveRevision({
      stored: {
        ...whole,
        lines: [line, { ...line, lineNo: 2, quantity: "9.000" }],
      },
    });
    const user = userEvent.setup();
    const first = renderRevisedPo();
    await typeQuantity(user, "5");
    await waitFor(() => {
      expect(drafts()).toHaveLength(1);
    });
    first.unmount();
    api.stored = submittedOrder({ poVersionNo: 2, version: 5 });

    renderRevisedPo();
    await waitFor(async () => {
      expect(await quantity()).toHaveValue("5");
    });
    expect(
      screen.getByRole("textbox", { name: "Quantity, line 2" }),
    ).toHaveValue("9");
    await compare(user);
    expect(requests.previews.at(-1)).toMatchObject({
      lines: [
        { itemNo: "I-0001", quantity: "5", unitPrice: "18.40" },
        { itemNo: "I-0001", quantity: "9", unitPrice: "18.40" },
      ],
    });
  });

  it("can be thrown away for the order as it is now", async () => {
    const { user } = await typedOverTheFirst();
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    expect(await quantity()).toHaveValue("3");
    expect(screen.queryByText(SINCE)).toBeNull();
    expect(await compareButton()).toHaveAccessibleDescription(
      "Change something first: so far this is PO version 2.",
    );
    expect(drafts()).toEqual([]);
  });
});
