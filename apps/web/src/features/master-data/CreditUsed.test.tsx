import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { must } from "@/test/must";
import { CreditUsed } from "./CreditUsed";
import { hidden, load, shown } from "./masterDataTestKit";

beforeAll(load);

const show = (used: string | null, limit: string | null) =>
  render(
    <CreditUsed
      customer={{
        balanceLcy:
          used === null
            ? hidden("customer.balanceLcy", "role")
            : shown("customer.balanceLcy", used),
        // The two figures could be hidden for reasons of their own.
        creditLimitLcy:
          limit === null
            ? hidden("customer.creditLimitLcy", "price")
            : shown("customer.creditLimitLcy", limit),
      }}
    />,
  );
const figure = () => screen.getByRole("definition");
const bar = () => document.querySelector<HTMLElement>(".rec-bar");
const width = () => must(must(bar()).querySelector("span")).style.width;

describe("the credit a customer has used", () => {
  it("says it against the limit, and draws the same share", () => {
    show("27000.00", "108000.00");
    expect(screen.getByRole("term")).toHaveTextContent("Credit used");
    expect(figure()).toHaveTextContent(/^USD 27,000\.00 of USD 108,000\.00$/);
    expect(width()).toBe("25%");
    // The picture says nothing that the words do not.
    expect(bar()).toHaveAttribute("aria-hidden", "true");
    expect(bar()).not.toHaveAttribute("data-over");
  });

  it("says by how much the limit is passed, in words and in red", () => {
    show("108000.01", "108000.00");
    expect(figure()).toHaveTextContent("USD 0.01 over the limit");
    expect(must(figure().querySelector("p"))).toHaveAttribute(
      "data-late",
      "true",
    );
    expect(bar()).toHaveAttribute("data-over", "true");
    expect(width()).toBe("100%");
  });

  it("fills the bar and no more, however far the limit is passed", () => {
    show("216000.00", "108000.00");
    expect(figure()).toHaveTextContent("USD 108,000.00 over the limit");
    expect(width()).toBe("100%");
  });

  it("is not over at the limit itself", () => {
    show("108000.00", "108000.00");
    expect(figure()).not.toHaveTextContent("over the limit");
    expect(bar()).not.toHaveAttribute("data-over");
  });

  it("draws an empty bar for a customer that is owed money", () => {
    show("-250.00", "108000.00");
    expect(width()).toBe("0%");
  });

  it("takes a limit of 0 as no limit, as Business Central does", () => {
    show("27000.00", "0.00");
    expect(figure()).toHaveTextContent("USD 27,000.00No credit limit");
    expect(bar()).toBeNull();
  });

  const FOR_THE_ROLE = "Your role does not include this detail.";
  const FOR_PRICES = "Prices are hidden unless your role works with pricing.";

  it.each([
    ["both figures", null, null, FOR_THE_ROLE],
    ["the limit", "27000.00", null, FOR_PRICES],
    ["the balance", null, "108000.00", FOR_THE_ROLE],
  ])(
    "says that it is hidden, and why, when %s may not be read",
    async (_, used, limit, reason) => {
      const user = userEvent.setup();
      show(used, limit);
      expect(screen.getByRole("img", { name: "Hidden" })).toBeVisible();
      expect(figure()).not.toHaveTextContent(/USD/);
      expect(bar()).toBeNull();
      await user.hover(
        screen.getByRole("button", { name: "Why is this hidden?" }),
      );
      expect(
        within(await screen.findByRole("tooltip")).getByText(reason),
      ).toBeVisible();
    },
  );
});
