import { render, screen } from "@testing-library/react";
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
        creditLimitLcy:
          limit === null
            ? hidden("customer.creditLimitLcy", "role")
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

  it.each([
    ["both figures", null, null],
    ["the limit", "27000.00", null],
    ["the balance", null, "108000.00"],
  ])("says that it is hidden when %s may not be read", (_, used, limit) => {
    show(used, limit);
    expect(screen.getByRole("img", { name: "Hidden" })).toBeVisible();
    expect(figure()).not.toHaveTextContent(/USD/);
    expect(bar()).toBeNull();
  });
});
