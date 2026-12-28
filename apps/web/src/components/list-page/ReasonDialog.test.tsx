import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useToastStore } from "@/components/common/toast";
import { ApiError } from "@/lib/api/errors";
import { held } from "@/test/held";
import { watchProgress } from "@/test/watchProgress";
import { ReasonDialog } from "./ReasonDialog";

function Harness({
  onConfirm,
}: {
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(true);
  return (
    <ReasonDialog
      open={open}
      onOpenChange={setOpen}
      title="Void SO-0001?"
      confirmLabel="Void order"
      doneMessage="Voided SO-0001"
      onConfirm={onConfirm}
    />
  );
}

function draw(onConfirm: (reason: string) => Promise<unknown>) {
  render(
    <MemoryRouter>
      <Harness onConfirm={onConfirm} />
    </MemoryRouter>,
  );
  return screen.findByRole("button", { name: "Void order" });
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
      "Voided SO-0001",
    ]);
  });

  it("stays open after a refusal, with the server's words and a button to press again", async () => {
    const confirm = await draw(() =>
      Promise.reject(
        new ApiError("CONFLICT", "It was voided already.", 409, "trace-void-1"),
      ),
    );
    const states = watchProgress(confirm);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "Entered twice");
    await user.click(confirm);
    expect(await screen.findByText(/It was voided already/)).toBeVisible();
    expect(states).toEqual(["at rest", "working", "at rest"]);
    expect(confirm).toBeEnabled();
    expect(useToastStore.getState().items).toEqual([]);
  });
});
