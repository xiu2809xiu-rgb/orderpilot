import type { MaskedField } from "@orderpilot/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  amountOf,
  MaskedColumnHeader,
  maskedColumnReason,
  MaskedMoney,
  QuietDash,
} from ".";

// A list with an amount some roles may not see: the column says so once, in its
// head, and one cell that can be read keeps the column as it is.

const SHOWN: MaskedField = {
  field: "item.unitCost",
  classification: "confidential",
  masked: false,
  value: "1250.50",
  reason: null,
};
const PRICE: MaskedField = {
  ...SHOWN,
  masked: true,
  value: null,
  reason: "price",
};
const NO_REASON: MaskedField = { ...PRICE, reason: null };

beforeAll(async () => {
  await i18n.loadNamespaces(["components"]);
});

describe("a column a role may not see", () => {
  it("is hidden as a whole only when no row shows a value", () => {
    expect(maskedColumnReason([PRICE, PRICE])).toBe("price");
    expect(maskedColumnReason([PRICE, SHOWN])).toBeNull();
    expect(maskedColumnReason([SHOWN, PRICE])).toBeNull();
  });

  it("is not hidden while the list has no rows", () => {
    expect(maskedColumnReason([])).toBeNull();
  });

  it("names the role when the server gave no reason", () => {
    expect(maskedColumnReason([NO_REASON])).toBe("role");
  });

  it("gives the reason from its head, for a pointer and for the keyboard", async () => {
    const user = userEvent.setup();
    render(<MaskedColumnHeader label="Amount" reason="price" />);
    const why = screen.getByRole("button", { name: "Why is Amount hidden?" });
    const reason = i18n.t("components:masked.reasons.price");
    expect(reason).not.toBe("masked.reasons.price");

    await user.click(why);
    expect(await screen.findByText(reason)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByText(reason)).not.toBeInTheDocument();

    expect(why).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText(reason)).toBeInTheDocument();
  });

  it("keeps a dash in its cells, said in words to a screen reader", () => {
    render(<QuietDash />);
    expect(screen.getByText("Hidden for your role")).toHaveClass("sr-only");
    expect(screen.getByText("-")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("an amount the server may have kept back", () => {
  it("shows the amount when it may be seen", () => {
    render(<MaskedMoney field={SHOWN} />);
    expect(screen.getByText("USD 1,250.50")).toBeInTheDocument();
    expect(amountOf(SHOWN)).toBe("USD 1,250.50");
  });

  it("shows it in the record's own currency", () => {
    render(<MaskedMoney field={SHOWN} currency="SGD" />);
    expect(screen.getByText("SGD 1,250.50")).toBeInTheDocument();
    expect(amountOf(SHOWN, "SGD")).toBe("SGD 1,250.50");
  });

  it("shows the mask, never a figure, when it may not", () => {
    render(<MaskedMoney field={PRICE} />);
    expect(
      screen.getByRole("button", { name: "Why is this hidden?" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/USD/)).not.toBeInTheDocument();
    expect(amountOf(PRICE)).toBeNull();
  });

  it.each([
    ["was masked but still sent", { ...SHOWN, masked: true }],
    ["is not there, whatever the mark says", { ...SHOWN, value: null }],
  ])("shows no figure for one that %s", (_, field) => {
    render(<MaskedMoney field={field} />);
    expect(screen.getByRole("img", { name: "Hidden" })).toBeInTheDocument();
    expect(screen.queryByText(/USD/)).not.toBeInTheDocument();
    expect(amountOf(field)).toBeNull();
  });

  it.each([
    ["the server's reason", PRICE, "price"],
    ["the role, when the server gave none", NO_REASON, "role"],
  ] as const)("says why: %s", async (_, field, reason) => {
    render(<MaskedMoney field={field} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Why is this hidden?" }),
    );
    expect(
      await screen.findByText(i18n.t(`components:masked.reasons.${reason}`)),
    ).toBeInTheDocument();
  });
});
