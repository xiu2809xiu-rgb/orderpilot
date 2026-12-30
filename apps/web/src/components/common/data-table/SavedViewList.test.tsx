import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { must } from "@/test/must";
import { SavedViewList } from "./SavedViewList";

const save = vi.fn();

function show() {
  render(
    <SavedViewList
      saved={[]}
      onApply={vi.fn()}
      onSave={save}
      onDelete={vi.fn()}
    />,
  );
}

const field = () => screen.getByLabelText("Name for this view");
const button = () => screen.getByRole("button", { name: "Save current view" });

beforeAll(async () => {
  await i18n.loadNamespaces("components");
});

beforeEach(() => {
  save.mockClear();
});

describe("the name of a new saved view", () => {
  it("is kept without the spaces around it, and the field is empty for the next one", async () => {
    const user = userEvent.setup();
    show();
    await user.type(field(), "  Late ones  {Enter}");
    expect(save.mock.calls).toEqual([["Late ones"]]);
    expect(field()).toHaveValue("");
  });

  it("is asked for: nothing is saved without one, or under spaces", async () => {
    const user = userEvent.setup();
    show();
    expect(button()).toBeDisabled();
    await user.type(field(), "   ");
    expect(button()).toBeDisabled();
    const form = must(field().closest("form"));
    // Enter in the field sends the form too. False: the page is not loaded anew.
    expect(fireEvent.submit(form)).toBe(false);
    expect(save).not.toHaveBeenCalled();
    await user.type(field(), "Late ones");
    expect(button()).toBeEnabled();
  });

  it("stops at sixty characters, which a line of the list still holds", async () => {
    const user = userEvent.setup();
    show();
    await user.type(field(), "a".repeat(61));
    expect(field()).toHaveValue("a".repeat(60));
  });
});
