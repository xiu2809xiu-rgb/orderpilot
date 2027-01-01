import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { lazyBackend } from "@/i18n";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// A file of its own, because a word file that has been fetched once stays.

vi.mock("../pages/SettingsPage", () => ({
  SettingsPage: () => <h1>The page</h1>,
}));

it("brings the palette's words along, so the first Control K asks for no more", async () => {
  // The browser is never busy here, so all that is fetched ahead comes at once.
  vi.stubGlobal("requestIdleCallback", (task: () => void) => {
    task();
    return 1;
  });
  vi.stubGlobal("cancelIdleCallback", () => undefined);
  const read = vi.spyOn(lazyBackend, "read");
  const user = userEvent.setup();
  renderApp("/settings", { session: sessionFor("SUPPORT") });
  expect(
    await screen.findByRole("heading", { name: "The page" }),
  ).toBeInTheDocument();
  await vi.dynamicImportSettled();
  read.mockClear();

  await user.keyboard("{Control>}k{/Control}");
  expect(
    await screen.findByRole("dialog", { name: "Command palette" }),
  ).toBeInTheDocument();
  expect(read.mock.calls.map(([, words]) => words)).toEqual([]);
});
