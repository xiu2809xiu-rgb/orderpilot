import { act, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { melt } from "@/components/ui/placeholderRef";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// A file of its own, because a module that has been fetched once stays.

it("fetches the fade of the placeholders once the browser is idle, and not before", async () => {
  // The test says when the browser is idle.
  const waiting: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (task: () => void) =>
    waiting.push(task),
  );
  vi.stubGlobal("cancelIdleCallback", () => undefined);
  const load = vi.spyOn(melt, "load");
  renderApp("/settings", { session: sessionFor("SUPPORT") });
  // The first page is drawn without it: its first placeholders go at once.
  await screen.findByRole("heading", { level: 1, name: "Settings" });
  expect(waiting).not.toHaveLength(0);
  expect(load).not.toHaveBeenCalled();

  act(() => {
    for (const task of waiting.splice(0)) task();
  });
  expect(load).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    expect(melt.current()).toBeDefined();
  });
});
