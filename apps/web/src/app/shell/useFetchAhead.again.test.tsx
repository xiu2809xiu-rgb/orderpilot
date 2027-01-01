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

it("asks again at Control K for the words that did not come ahead", async () => {
  // The browser is never busy here, so all that is fetched ahead comes at once.
  vi.stubGlobal("requestIdleCallback", (task: () => void) => {
    task();
    return 1;
  });
  vi.stubGlobal("cancelIdleCallback", () => undefined);
  const fetchWords = lazyBackend.read.bind(lazyBackend);
  const failed: string[] = [];
  let offline = true;
  vi.spyOn(lazyBackend, "read").mockImplementation((language, words, done) => {
    if (offline && ["record-tabs", "settings"].includes(words)) {
      failed.push(words);
      done(new Error("offline"), null);
      return;
    }
    fetchWords(language, words, done);
  });
  const user = userEvent.setup();
  renderApp("/settings", { session: sessionFor("SUPPORT") });
  expect(
    await screen.findByRole("heading", { name: "The page" }),
  ).toBeInTheDocument();
  await vi.dynamicImportSettled();
  expect(failed).toEqual(["record-tabs", "settings"]);

  offline = false;
  await user.keyboard("{Control>}k{/Control}");
  expect(
    await screen.findByRole("option", { name: "Help and words" }),
  ).toBeInTheDocument();
});
