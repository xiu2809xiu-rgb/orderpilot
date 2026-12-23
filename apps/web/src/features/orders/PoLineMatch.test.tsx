import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyLine } from "@/components/lines-grid";
import i18n from "@/i18n";
import { PoLineMatch } from "./PoLineMatch";
import type { OrderFormInput } from "./orderFormSchema";
import type { OrderForm } from "./orderFormValues";
import { seedOf } from "./seedTestKit";

beforeAll(() => i18n.loadNamespaces(["orders"]));

function Harness({
  lineId,
  locked,
  line: given,
}: {
  lineId: string;
  locked: boolean;
  line?: ReturnType<typeof seedOf>["lines"][number];
}) {
  const form = useForm<OrderFormInput>({
    defaultValues: { lines: [{ ...emptyLine(), lineId: "po-doc-0" }] },
  });
  const [first] = seedOf().lines;
  const line = given ?? first;
  if (!line) throw new Error("fixture");
  return (
    <ul>
      <PoLineMatch
        form={form as unknown as OrderForm}
        line={line}
        lineId={lineId}
        locked={locked}
      />
    </ul>
  );
}

const USE = {
  name: "Use item I-0001 Norvale Wireless Mouse for line 1",
};

describe("a line of the PO beside its match", () => {
  it("offers a possible match while its row is in the form", () => {
    render(<Harness lineId="po-doc-0" locked={false} />);
    expect(screen.getByRole("button", USE)).toBeEnabled();
    expect(screen.getByText("Line 1: NV-WM-100 Wireless mouse")).toBeVisible();
    expect(
      screen.getByText("As printed: quantity 2, unit price 18.4000."),
    ).toBeVisible();
  });

  it("offers nothing and says why when its own row was removed", () => {
    render(<Harness lineId="po-doc-9" locked={false} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(
      screen.getByText("This line was removed from the order."),
    ).toBeVisible();
  });

  it("names the pick once it is chosen and keeps the focus on the button", async () => {
    const user = userEvent.setup();
    render(<Harness lineId="po-doc-0" locked={false} />);
    await user.click(screen.getByRole("button", USE));
    const chosen = screen.getByRole("button", {
      name: "Chosen: item I-0001 Norvale Wireless Mouse for line 1",
    });
    expect(chosen).toHaveTextContent("Chosen");
    expect(chosen).toHaveAttribute("aria-disabled", "true");
    expect(chosen).not.toBeDisabled();
    expect(chosen).toHaveFocus();
    // A second press changes nothing.
    await user.click(chosen);
    expect(chosen).toHaveFocus();
  });

  it("says a figure that was not printed in words, not with a dash", () => {
    const [first] = seedOf().lines;
    if (!first) throw new Error("fixture");
    render(
      <Harness
        lineId="po-doc-0"
        locked={false}
        line={{ ...first, printedQuantity: null, printedUnitPrice: null }}
      />,
    );
    expect(
      screen.getByText(
        "As printed: quantity not printed, unit price not printed.",
      ),
    ).toBeVisible();
  });

  it("cannot be pressed while the form is locked", () => {
    render(<Harness lineId="po-doc-0" locked />);
    expect(screen.getByRole("button", USE)).toBeDisabled();
  });
});
