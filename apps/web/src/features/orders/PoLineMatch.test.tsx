import { render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyLine } from "@/components/lines-grid";
import i18n from "@/i18n";
import { PoLineMatch } from "./PoLineMatch";
import type { OrderFormInput } from "./orderFormSchema";
import type { OrderForm } from "./orderFormValues";
import { seedOf } from "./seedTestKit";

beforeAll(() => i18n.loadNamespaces(["orders"]));

function Harness({ lineId, locked }: { lineId: string; locked: boolean }) {
  const form = useForm<OrderFormInput>({
    defaultValues: { lines: [{ ...emptyLine(), lineId: "po-doc-0" }] },
  });
  const [line] = seedOf().lines;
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

  it("cannot write into another row when its own was removed", () => {
    render(<Harness lineId="po-doc-9" locked={false} />);
    expect(screen.getByRole("button", USE)).toBeDisabled();
  });

  it("cannot be pressed while the form is locked", () => {
    render(<Harness lineId="po-doc-0" locked />);
    expect(screen.getByRole("button", USE)).toBeDisabled();
  });
});
