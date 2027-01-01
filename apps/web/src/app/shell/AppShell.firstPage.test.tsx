import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { lazyBackend } from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// A file of its own, because a module that has been fetched once stays.

/** What the shell has fetched, in its order, and the page that the test holds back. */
const network = vi.hoisted(() => ({
  fetched: [] as string[],
  page: Promise.withResolvers<undefined>(),
}));

vi.mock("./CommandPalette", () => {
  network.fetched.push("the palette");
  return { CommandPalette: () => <p>The palette is open</p> };
});
vi.mock("../SessionEndedDialog", () => {
  network.fetched.push("the session dialog");
  return { SessionEndedDialog: () => <p>Your session ended</p> };
});
vi.mock("../pages/SettingsPage", async () => {
  await network.page.promise;
  return { SettingsPage: () => <h1>The page</h1> };
});

it("fetches nothing ahead while the first page is on its way, and the rest once it is there", async () => {
  // The browser is never busy here, so only the page can hold anything back.
  vi.stubGlobal("requestIdleCallback", (task: () => void) => {
    task();
    return 1;
  });
  vi.stubGlobal("cancelIdleCallback", () => undefined);
  const user = userEvent.setup();
  renderApp("/settings", { session: sessionFor("SUPPORT") });
  expect(
    await screen.findByRole("navigation", { name: "Main navigation" }),
  ).toBeInTheDocument();
  await vi.dynamicImportSettled();
  expect(network.fetched).toEqual([]);

  // Whoever asks for one of them gets it then, and its words with it: the
  // palette that stands in here asks for none itself.
  const read = vi.spyOn(lazyBackend, "read");
  await user.keyboard("{Control>}k{/Control}");
  expect(await screen.findByText("The palette is open")).toBeInTheDocument();
  expect(network.fetched).toEqual(["the palette"]);
  expect(read.mock.calls.map(([, words]) => words)).toContain("record-tabs");
  expect(screen.queryByRole("heading", { name: "The page" })).toBeNull();

  await act(async () => {
    network.page.resolve(undefined);
    await network.page.promise;
  });
  expect(
    await screen.findByRole("heading", { name: "The page" }),
  ).toBeInTheDocument();
  await waitFor(() => {
    expect(network.fetched).toEqual(["the palette", "the session dialog"]);
  });
  expect(useSessionStore.getState().status).toBe("active");
});
