import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import type { ItemDetail } from "@orderpilot/shared";
import { must } from "@/test/must";
import { load, purchaseLine } from "./masterDataTestKit";
import { NextDelivery } from "./NextDelivery";

beforeAll(load);

const show = (purchaseLines: ItemDetail["purchaseLines"]) =>
  render(
    <NextDelivery item={{ purchaseLines, vendorName: "Synthetic Vendor" }} />,
  );
const figure = () => screen.getByRole("definition");

describe("the next delivery of an item", () => {
  it("says how many come and when, and under it from whom", () => {
    show([purchaseLine(), purchaseLine({ purchaseOrderNo: "PO-0050" })]);
    expect(screen.getByRole("term")).toHaveTextContent("Next delivery");
    expect(screen.getByText("300 units on 24 Nov 2026")).toBeVisible();
    expect(screen.getByText("PO-0041 from Synthetic Vendor")).toBeVisible();
    expect(figure()).not.toHaveTextContent("PO-0050");
  });

  it.each([
    [1, "300 units, 1 day late"],
    [9, "300 units, 9 days late"],
  ])("says that it is %s days late, in words and in red", (days, words) => {
    show([
      purchaseLine({ daysOverdue: days, expectedReceiptDate: "2026-11-02" }),
    ]);
    expect(screen.getByText(words)).toHaveAttribute("data-late", "true");
    expect(
      screen.getByText("PO-0041 from Synthetic Vendor, expected on 2 Nov 2026"),
    ).toBeVisible();
  });

  it("says that nothing is on order", () => {
    show([]);
    expect(figure()).toHaveTextContent(/^Nothing on order$/);
    expect(must(figure().querySelector("p"))).not.toHaveAttribute("data-late");
  });
});
