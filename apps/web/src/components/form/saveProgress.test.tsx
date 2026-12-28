import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { ApiError } from "@/lib/api/errors";
import { KitForm, LABELS, renderInRouter, signInAs, VALID } from "./kitHarness";

beforeAll(async () => {
  await i18n.loadNamespaces("form");
});

beforeEach(() => {
  localStorage.clear();
  signInAs("SUPPORT");
});

const save = () => screen.getByRole("button", { name: "Save" });
const shown = () => save().dataset.progress;

/** A save the test ends itself: well, or with an error. */
function heldSave() {
  const ends: { well: () => void; badly: (error: Error) => void }[] = [];
  const onSave = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        ends.push({ well: resolve, badly: reject });
      }),
  );
  return {
    onSave,
    end: (how: "well" | Error) =>
      act(async () => {
        const last = ends.at(-1);
        if (how === "well") last?.well();
        else last?.badly(how);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }),
  };
}

/** A changed form, its save still to be pressed. */
async function changed(onSave: () => Promise<unknown>) {
  const user = userEvent.setup();
  renderInRouter(<KitForm defaults={VALID} onSave={onSave} />);
  await user.type(
    await screen.findByRole("textbox", { name: LABELS.remarks }),
    "A",
  );
  return user;
}

describe("what Save shows of a save", () => {
  it("a ring while it runs, then a tick, then nothing", async () => {
    const { onSave, end } = heldSave();
    const user = await changed(onSave);
    expect(shown()).toBeUndefined();
    await user.click(save());
    expect(shown()).toBe("working");
    expect(save()).toHaveFocus();

    await end("well");
    expect(shown()).toBe("done");
    expect(save()).toHaveFocus();
    await waitFor(() => {
      expect(shown()).toBeUndefined();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("the same when Ctrl+S started it, and the keyboard stays in the field", async () => {
    const { onSave, end } = heldSave();
    const user = await changed(onSave);
    await user.keyboard("{Control>}s{/Control}");
    expect(shown()).toBe("working");
    await end("well");
    expect(shown()).toBe("done");
    expect(screen.getByRole("textbox", { name: LABELS.remarks })).toHaveFocus();
  });

  it("no tick when the server refuses it, and a tick when the second try goes through", async () => {
    const { onSave, end } = heldSave();
    const user = await changed(onSave);
    await user.click(save());
    await end(new ApiError("CONFLICT", "Not now.", 409, "trace-1"));
    expect(shown()).toBeUndefined();

    await user.click(save());
    expect(shown()).toBe("working");
    await end("well");
    expect(shown()).toBe("done");
  });

  it("no tick when a field is wrong, also right after a save that went through", async () => {
    const { onSave, end } = heldSave();
    const user = await changed(onSave);
    await user.click(save());
    await end("well");
    expect(shown()).toBe("done");

    const remarks = screen.getByRole("textbox", { name: LABELS.remarks });
    await user.type(remarks, "far too many letters");
    await user.click(save());
    await screen.findByText("Keep remarks to 10 characters.");
    expect(shown()).toBeUndefined();
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
