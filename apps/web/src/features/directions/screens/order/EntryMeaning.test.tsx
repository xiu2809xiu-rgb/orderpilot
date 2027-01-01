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

  it.each([
    ["open", "Only a revised PO can change it."],
    ["pi-sent", "Its PI has gone out, so a revised PO cannot change it."],
    ["on-hold", "A revised PO can change it once its hold is cleared."],
    ["finished", "It cannot be changed."],
  ] as const)(
    "says what may still change a submitted order: %s",
    (poRevision, words) => {
      render(<EntryMeaning detail={submittedDetail({ poRevision })} />);
      expect(
        screen.getByText(`Entered here and submitted. ${words}`),
      ).toBeVisible();
    },
  );
});
