import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signInAs } from "@/components/form/kitHarness";
import i18n from "@/i18n";
import { renderDocument } from "./documentHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["form", "document-form"]);
});

beforeEach(() => {
  localStorage.clear();
  signInAs("SUPPORT");
});

const button = (name: string) => screen.getByRole("button", { name });
const shown = (name: string) => button(name).dataset.progress;
const emphasised = () =>
  screen
    .getAllByRole("button")
    .filter((one) => one.dataset.variant === "default")
    .map((one) => one.textContent);

/** A changed document whose save the test ends itself. */
async function changed() {
  const user = userEvent.setup();
  let finish: () => void = () => undefined;
  renderDocument({
    onSave: () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  });
  await user.type(await screen.findByRole("textbox", { name: "Remarks" }), "A");
  const end = () =>
    act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  return { user, end };
}

describe("a bar with two saves", () => {
  it.each([
    ["Save", "Save and new"],
    ["Save and new", "Save"],
  ])("shows the work of %s there and not on %s", async (pressed, other) => {
    const { user, end } = await changed();
    await user.click(button(pressed));
    expect(shown(pressed)).toBe("working");
    expect(shown(other)).toBeUndefined();
    expect(button(other)).toHaveAttribute("aria-disabled", "true");
    await end();
    expect(shown(pressed)).toBe("done");
    expect(shown(other)).toBeUndefined();
  });

  it("shows a save that Ctrl+S started on Save", async () => {
    const { user, end } = await changed();
    await user.keyboard("{Control>}s{/Control}");
    expect(shown("Save")).toBe("working");
    expect(shown("Save and new")).toBeUndefined();
    await end();
    expect(shown("Save")).toBe("done");
  });

  it("gives the main button an edge too, one that is not seen, and leaves the others theirs", async () => {
    await changed();
    expect(button("Save")).toHaveClass("border", "border-transparent");
    expect(button("Save and new")).toHaveClass("border");
    expect(button("Save and new")).not.toHaveClass("border-transparent");
  });

  it("keeps the emphasis on Save while it shows its work, then moves it to what comes next", async () => {
    const { user, end } = await changed();
    expect(emphasised()).toEqual(["Save"]);
    await user.click(button("Save"));
    expect(emphasised()).toEqual(["Save"]);
    await end();
    expect(shown("Save")).toBe("done");
    expect(emphasised()).toEqual(["Save"]);
    await waitFor(() => {
      expect(emphasised()).toEqual(["Submit for approval"]);
    });
    expect(shown("Save")).toBeUndefined();
  });
});
