import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, expect, it } from "vitest";
import { AuditPackButton } from "./AuditPackButton";
import { loadPackWords, renderAsked, servePackContents } from "./packTestKit";

beforeAll(async () => {
  await loadPackWords();
  // The first press fetches the dialog. Loaded here, so that a slow disk is
  // not taken for a fault.
  await import("./AuditPackDialog");
});

it("opens the pack of its own record, and has the focus again once that has closed", async () => {
  const asked = servePackContents();
  const user = userEvent.setup();
  renderAsked(
    <AuditPackButton
      subject={{
        scope: { kind: "vendor", value: "V-0003" },
        name: "Quenby Origin Works",
      }}
    />,
  );
  // Time for a dialog that nobody asked for to come.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(screen.queryByRole("dialog")).toBeNull();
  const button = screen.getByRole("button", { name: "Audit pack" });
  await user.click(button);
  expect(
    await screen.findByRole("dialog", {
      name: "Audit pack of Quenby Origin Works",
    }),
  ).toBeVisible();
  expect(await screen.findByText("4 papers, 1 order")).toBeVisible();
  expect(asked).toEqual(["vendor V-0003"]);

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => {
    expect(button).toHaveFocus();
  });
});
