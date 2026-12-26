import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { foundField } from "./fieldsHarness";
import { ReadAsNote } from "./ReadAsNote";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake"]);
});

const total = foundField({ id: "total", key: "total", group: "totals" });
const due = foundField({ id: "amountDue", key: "amountDue", group: "totals" });

describe("the note on what a kind of document prints", () => {
  it("says a packing list prints no prices", async () => {
    render(<ReadAsNote type="PACKING_LIST" fields={[foundField()]} />);
    expect(
      screen.getByText("A packing list prints no prices, so none are read."),
    ).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says a proforma invoice with a total and no amount due prints none", () => {
    render(<ReadAsNote type="PROFORMA_INVOICE" fields={[total]} />);
    expect(
      screen.getByText(
        "No amount due now is printed on this proforma invoice.",
      ),
    ).toBeVisible();
  });

  it("says nothing for a proforma invoice that prints its due amount, or no total", () => {
    const view = render(
      <ReadAsNote type="PROFORMA_INVOICE" fields={[total, due]} />,
    );
    expect(view.container).toBeEmptyDOMElement();
    view.unmount();
    const bare = render(
      <ReadAsNote type="PROFORMA_INVOICE" fields={[foundField()]} />,
    );
    expect(bare.container).toBeEmptyDOMElement();
  });

  it("says nothing for a customer PO or an invoice", () => {
    for (const type of ["CUSTOMER_PO", "SALES_INVOICE"] as const) {
      const view = render(<ReadAsNote type={type} fields={[total]} />);
      expect(view.container, type).toBeEmptyDOMElement();
      view.unmount();
    }
  });
});
