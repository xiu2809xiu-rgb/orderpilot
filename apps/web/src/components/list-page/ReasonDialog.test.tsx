import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useToastStore } from "@/components/common/toast";
import { ONE_PRESS_MS } from "@/components/common/useHold";
import { ApiError } from "@/lib/api/errors";
import { held } from "@/test/held";
import { pressOnce } from "@/test/pressTwice";
import { watchProgress } from "@/test/watchProgress";
import { ReasonDialog } from "./ReasonDialog";

type OnConfirm = (reason: string) => Promise<unknown>;

const REJECT = {
  title: "Reject SO-0001?",
  confirmLabel: "Reject order",
  doneMessage: "Rejected SO-0001",
};
const VOID = {
  title: "Void SO-0001?",
  confirmLabel: "Hold to void order",
  doneMessage: "Voided SO-0001",
  hold: true,
};

function Harness(props: typeof REJECT & { onConfirm: OnConfirm }) {
  const [open, setOpen] = useState(true);
  return <ReasonDialog open={open} onOpenChange={setOpen} {...props} />;
}

function draw(onConfirm: OnConfirm, words: typeof REJECT = REJECT) {
  render(
    <MemoryRouter>
      <Harness {...words} onConfirm={onConfirm} />
    </MemoryRouter>,
  );
  return screen.findByRole("button", { name: words.confirmLabel });
}

describe("the dialog that asks why", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["list-page", "form"]);
  });
  beforeEach(() => {
    useToastStore.setState({ items: [] });
  });

  it("shows the ring until the reason is recorded, sends it once, and closes without a tick", async () => {
    const answer = held();
    const reasons: string[] = [];
    const confirm = await draw((reason) => {
      reasons.push(reason);
      return answer.promise;
    });
    const states = watchProgress(confirm);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "Entered twice");
    await user.click(confirm);
    await waitFor(() => {
      expect(confirm).toHaveAttribute("data-progress", "working");
    });
    await user.click(confirm);
    answer.release();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(states).toEqual(["at rest", "working", "gone"]);
    expect(reasons).toEqual(["Entered twice"]);
    expect(useToastStore.getState().items.map((item) => item.message)).toEqual([
      "Rejected SO-0001",
    ]);
  });

  it("stays open after a refusal, with the server's words and a button to press again", async () => {
    const confirm = await draw(() =>
      Promise.reject(
        new ApiError("CONFLICT", "It was decided already.", 409, "trace-1"),
      ),
    );
    const states = watchProgress(confirm);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "Entered twice");
    await user.click(confirm);
    expect(await screen.findByText(/It was decided already/)).toBeVisible();
    expect(states).toEqual(["at rest", "working", "at rest"]);
    expect(confirm).toBeEnabled();
    expect(useToastStore.getState().items).toEqual([]);
  });

  it("is sent by Ctrl+Enter from the field, and says so", async () => {
    const reasons: string[] = [];
    await draw((reason) => Promise.resolve(reasons.push(reason)));
    const user = userEvent.setup();
    const field = screen.getByRole("textbox");
    expect(field).toHaveAccessibleDescription(/Ctrl\+Enter confirms/);
    await user.type(field, "Entered twice");
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(reasons).toEqual(["Entered twice"]);
  });
});

describe("the same dialog before a step that is hard to undo", () => {
  /** Ctrl and Enter on what has the focus, so much later than now. */
  const ctrlEnter = (
    type: "keyDown" | "keyUp",
    later: number,
    repeat = false,
  ) => {
    const on = document.activeElement ?? document.body;
    const event = createEvent[type](on, {
      key: "Enter",
      ctrlKey: true,
      repeat,
    });
    Object.defineProperty(event, "timeStamp", {
      value: event.timeStamp + later,
    });
    return fireEvent(on, event);
  };

  it("is confirmed by the second press, and shows the ring until the reason is recorded", async () => {
    const answer = held();
    const reasons: string[] = [];
    const confirm = await draw((reason) => {
      reasons.push(reason);
      return answer.promise;
    }, VOID);
    const states = watchProgress(confirm);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "Entered twice");
    await user.click(confirm);
    expect(confirm).toHaveAccessibleName("Press again to confirm");
    expect(reasons).toEqual([]);
    pressOnce(confirm);
    await waitFor(() => {
      expect(confirm).toHaveAttribute("data-progress", "working");
    });
    answer.release();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(states).toEqual(["at rest", "working", "gone"]);
    expect(reasons).toEqual(["Entered twice"]);
    expect(useToastStore.getState().items.map((item) => item.message)).toEqual([
      "Voided SO-0001",
    ]);
  });

  it("takes Ctrl+Enter for the first press only, and moves the keyboard to its button", async () => {
    const reasons: string[] = [];
    const confirm = await draw(
      (reason) => Promise.resolve(reasons.push(reason)),
      VOID,
    );
    const user = userEvent.setup();
    const field = screen.getByRole("textbox");
    expect(field).not.toHaveAccessibleDescription(/Ctrl/);
    await user.type(field, "Entered twice");
    // False: the browser does nothing of its own with the keys.
    expect(ctrlEnter("keyDown", 0)).toBe(false);
    expect(confirm).toHaveFocus();
    expect(confirm).toHaveAccessibleName("Press again to confirm");
    // Keys that stay down are still the first press, however long.
    const click = vi.spyOn(confirm, "click");
    ctrlEnter("keyDown", 2 * ONE_PRESS_MS, true);
    expect(click).not.toHaveBeenCalled();
    ctrlEnter("keyUp", 3 * ONE_PRESS_MS);
    expect(confirm).toHaveAccessibleName("Press again to confirm");
    expect(reasons).toEqual([]);
    ctrlEnter("keyDown", 4 * ONE_PRESS_MS);
    ctrlEnter("keyUp", 4 * ONE_PRESS_MS);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(reasons).toEqual(["Entered twice"]);
  });

  it("asks for the reason at the first press when there is none", async () => {
    const reasons: string[] = [];
    await draw((reason) => Promise.resolve(reasons.push(reason)), VOID);
    const field = screen.getByRole("textbox");
    field.focus();
    ctrlEnter("keyDown", 0);
    expect(await screen.findByText("Enter a reason")).toBeVisible();
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    expect(reasons).toEqual([]);
  });
});
