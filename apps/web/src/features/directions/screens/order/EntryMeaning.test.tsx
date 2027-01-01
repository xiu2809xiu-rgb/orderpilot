import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { loadNamespaces } from "../orders/ordersTestKit";
import { EntryMeaning } from "./EntryMeaning";
import { submittedDetail } from "./versions/versionsTestKit";

beforeAll(loadNamespaces);

describe("what became of an order entered here", () => {
  it("says on the page why a reader finds no form on a draft", () => {
    render(
      <EntryMeaning
        detail={submittedDetail({ captureState: "draft", poVersionNo: null })}
      />,
    );
    expect(
      screen.getByText(
        "Entered here as a draft. Only a role that may edit orders can change it.",
      ),
    ).toBeVisible();
  });

  it("says that a voided order cannot be changed", () => {
    render(
      <EntryMeaning
        detail={submittedDetail({ captureState: "void", poVersionNo: null })}
      />,
    );
    expect(
      screen.getByText("Entered here and voided. It cannot be changed."),
    ).toBeVisible();
  });

  it("says that only a revised PO changes a submitted order", () => {
    render(<EntryMeaning detail={submittedDetail()} />);
    expect(
      screen.getByText(
        "Entered here and submitted. Only a revised PO can change it.",
      ),
    ).toBeVisible();
  });

  it("says that a finished order cannot be changed", () => {
    render(
      <EntryMeaning
        detail={submittedDetail({ workflowStatus: "Cancelled" })}
      />,
    );
    expect(
      screen.getByText("Entered here and submitted. It cannot be changed."),
    ).toBeVisible();
  });
});
