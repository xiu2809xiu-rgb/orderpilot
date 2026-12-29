import { screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { melt } from "@/components/ui/placeholderRef";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// A file of its own, because a module that has been fetched once stays.

it("fetches the fade of the placeholders once the browser is idle, and not before", async () => {
  expect(melt.current()).toBeUndefined();
  renderApp("/settings", { session: sessionFor("SUPPORT") });
  // The first page is drawn without it: its first placeholders go at once.
  await screen.findByRole("heading", { level: 1, name: "Settings" });
  await waitFor(() => {
    expect(melt.current()).toBeDefined();
  });
});
