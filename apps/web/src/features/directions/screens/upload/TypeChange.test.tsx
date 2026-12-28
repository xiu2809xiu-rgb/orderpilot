import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { anyFormDirty } from "@/lib/dirty-forms";
import { axeViolations } from "@/test/axe";
import { choose } from "@/test/choose";
import { TypeChange } from "./TypeChange";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake"]);
});

type Props = ComponentProps<typeof TypeChange>;

function mount(over: Partial<Props> = {}) {
  return render(
    <TypeChange
      standing={null}
      startsReading={false}
      readAs={null}
      busy={false}
      onSave={vi.fn()}
      {...over}
    />,
  );
}

const pick = (type: string) =>
  choose(userEvent, screen.getByLabelText("Type of the document"), type);

describe("a type that was chosen and not saved", () => {
  it("is asked about before anything takes it away, and the one that stands already is not", async () => {
    mount({ standing: "CUSTOMER_PO" });
    expect(anyFormDirty()).toBe(false);
    await pick("Packing list");
    expect(anyFormDirty()).toBe(true);
    await pick("Customer PO");
    expect(anyFormDirty()).toBe(false);
  });
});

describe("Save type", () => {
  it("is off until a type is picked that differs from the one that stands", async () => {
    const onSave = vi.fn();
    mount({ standing: "CUSTOMER_PO", onSave });
    const save = screen.getByRole("button", { name: "Save type" });
    expect(save).toBeDisabled();
    await pick("Customer PO");
    expect(save).toBeDisabled();
    await pick("Packing list");
    await userEvent.click(save);
    expect(onSave).toHaveBeenCalledExactlyOnceWith("PACKING_LIST");
  });
});

describe("the notes before a type is saved", () => {
  it("says a kind that is read will read its fields, when none are stored", async () => {
    mount({ startsReading: true });
    await pick("Customer PO");
    expect(
      screen.getByText(/^OrderPilot will read its fields as a customer PO\./),
    ).toBeVisible();
  });

  it("says a packing list will be read too, when no fields are stored", async () => {
    mount({ startsReading: true });
    await pick("Packing list");
    expect(
      screen.getByText(/^OrderPilot will read its fields as a packing list\./),
    ).toBeVisible();
  });

  it("says a kind other than the one the fields were read as cannot be confirmed, and that it cannot be read again yet", async () => {
    mount({ readAs: "CUSTOMER_PO" });
    await pick("Packing list");
    expect(
      screen.getByText(
        "Its fields were read as a customer PO. As a packing list it cannot be confirmed: OrderPilot cannot read it again as another type yet.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/OrderPilot will read its fields/)).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says a proforma invoice cannot be confirmed when the fields were read as a PO, and nothing for the one they were read as", async () => {
    mount({ readAs: "CUSTOMER_PO" });
    await pick("Proforma invoice");
    expect(
      screen.getByText(
        "Its fields were read as a customer PO. As a proforma invoice it cannot be confirmed: OrderPilot cannot read it again as another type yet.",
      ),
    ).toBeVisible();
    await pick("Customer PO");
    expect(screen.queryByText(/^Its fields were read as/)).toBeNull();
  });

  it("says nothing for a kind that is not read, whatever is stored", async () => {
    mount({ startsReading: true, readAs: null });
    await pick("Air waybill (AWB)");
    expect(screen.queryByText(/OrderPilot will read its fields/)).toBeNull();
    expect(screen.queryByText(/Its fields were read as/)).toBeNull();
  });
});
