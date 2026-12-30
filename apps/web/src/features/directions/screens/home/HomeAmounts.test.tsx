import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import { must } from "@/test/must";
import {
  HIDDEN_PRICE,
  leadSays,
  loadHomeNamespaces,
  makeTask,
  price,
  renderHome,
  serveHome,
} from "./homeTestKit";

/**
 * The money of the task in hand: only on a task that a person decides with a
 * sum in mind, with what the figure is, and never a figure for a role whose
 * prices are masked. Whether prices may be seen is the server's own answer, on
 * each task (#275), so each case serves the task as that role receives it.
 */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

/** The facts under the sentence of the task in hand. */
async function factsOf(sentence: string): Promise<HTMLElement> {
  const lead = await screen.findByText(leadSays(sentence));
  return must(lead.parentElement?.querySelector<HTMLElement>(".home-facts"));
}

const raise = (amount = price("34614.72")) =>
  makeTask({
    kind: "RAISE_SPR",
    assigneeRole: "PRODUCT_MANAGER",
    orderNo: "SO-0082",
    ref: { recordNo: "SPR-20261115-0006", navisionNo: null },
    amount,
  });

const pay = (due: string, whole: string) =>
  makeTask({
    kind: "CONFIRM_PAYMENT",
    assigneeRole: "FINANCE",
    orderNo: "SO-0300",
    amount: price(whole),
    expectedPayment: {
      paymentType: "prepayment",
      amount: price(due),
      currencyCode: "USD",
    },
  });
const PAYMENT = "Confirm the payment from Synthetic Harbour Traders";

describe("the amount of the task in hand", () => {
  it("calls an SPR's figure the SPR amount, not the order's", async () => {
    serveHome({ tasks: [raise()] });
    renderHome("PRODUCT_MANAGER");
    expect(await factsOf("Raise the SPR for SO-0082")).toHaveTextContent(
      "SPR amount USD 34,614.72",
    );
  });

  it("calls the figure of an SPR to approve the SPR amount too", async () => {
    serveHome({
      tasks: [
        makeTask({
          kind: "APPROVE_SPR",
          assigneeRole: "APPROVER",
          orderNo: "SO-0083",
          ref: { recordNo: "SPR-20261115-0007", navisionNo: null },
          amount: price("1200.50"),
        }),
      ],
    });
    renderHome("APPROVER");
    expect(await factsOf("Approve SPR-20261115-0007")).toHaveTextContent(
      "SPR amount USD 1,200.50",
    );
  });

  it("says what is due and the order's whole total on a payment", async () => {
    serveHome({ tasks: [pay("8432.37", "16864.74")] });
    renderHome("FINANCE");
    expect(await factsOf(PAYMENT)).toHaveTextContent(
      "Due USD 8,432.37 of USD 16,864.74",
    );
  });

  it("does not say 'of' when what is due is the whole", async () => {
    serveHome({ tasks: [pay("500.00", "500.00")] });
    renderHome("FINANCE");
    const facts = await factsOf(PAYMENT);
    expect(facts).toHaveTextContent("Due USD 500.00");
    expect(facts).not.toHaveTextContent(" of USD");
  });

  it("calls the figure of a vendor PO to place the order value", async () => {
    serveHome({
      tasks: [
        makeTask({ kind: "PLACE_VENDOR_PO", assigneeRole: "PRODUCT_MANAGER" }),
      ],
    });
    renderHome("PRODUCT_MANAGER");
    expect(await factsOf("Place the vendor PO")).toHaveTextContent(
      "Order value USD 12,340.00",
    );
  });

  it.each([
    ["SUPPORT", "SEND_PI", "Send the PI to Synthetic Harbour Traders"],
    ["WAREHOUSE", "PACK_ORDER", "Pack the order for Synthetic Harbour Traders"],
    [
      "LOGISTICS",
      "ADD_SHIPPING_DOCUMENTS",
      "Add the shipping documents for Synthetic Harbour Traders",
    ],
  ] as const)(
    "leaves money out of a task that is not about it, a mask too (%s, %s)",
    async (role, kind, sentence) => {
      serveHome({
        tasks: [
          makeTask({
            kind,
            assigneeRole: role,
            amount: role === "SUPPORT" ? price("12340.00") : HIDDEN_PRICE,
          }),
        ],
      });
      renderHome(role);
      const facts = await factsOf(sentence);
      expect(facts).not.toHaveTextContent(/USD|Order value|Hidden/);
      expect(within(facts).queryByRole("button")).toBeNull();
    },
  );

  it("draws the mask with its reason where a figure would be, for a role that may not see prices", async () => {
    serveHome({ tasks: [raise(HIDDEN_PRICE)] });
    renderHome("PRODUCT_MANAGER");
    const facts = await factsOf("Raise the SPR for SO-0082");
    const mask = await within(facts).findByRole("button", { name: /Hidden/ });
    expect(mask).toHaveAccessibleDescription(
      "Hidden: prices are for roles that work with pricing",
    );
    // The label stays, so the mask says which figure is hidden.
    expect(facts).toHaveTextContent("SPR amount");
    expect(facts).not.toHaveTextContent(/USD|34,614/);
  });

  it("draws the mask where a payment's figures would be, and no 'of'", async () => {
    const task = pay("8432.37", "16864.74");
    serveHome({
      tasks: [
        {
          ...task,
          amount: HIDDEN_PRICE,
          expectedPayment: {
            paymentType: "prepayment",
            amount: HIDDEN_PRICE,
            currencyCode: "USD",
          },
        },
      ],
    });
    renderHome("FINANCE");
    const facts = await factsOf(PAYMENT);
    await waitFor(() => {
      within(facts).getByRole("button", { name: /Hidden/ });
    });
    expect(facts).toHaveTextContent("Due");
    expect(facts).not.toHaveTextContent(/ of |USD/);
  });

  it("draws neither a label nor a mask when the task carries no amount", async () => {
    const task = raise();
    delete task.amount;
    serveHome({ tasks: [task] });
    renderHome("PRODUCT_MANAGER");
    const facts = await factsOf("Raise the SPR for SO-0082");
    expect(facts).not.toHaveTextContent("SPR amount");
    expect(within(facts).queryByRole("button", { name: /Hidden/ })).toBeNull();
  });
});
