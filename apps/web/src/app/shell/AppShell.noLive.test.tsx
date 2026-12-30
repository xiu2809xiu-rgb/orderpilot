import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { ASK_AGAIN_MS } from "@/lib/deferred";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

/** How often the shell has asked for the chunk of the live updates, and whether it can be had. */
const chunk = vi.hoisted(() => ({ asked: 0, there: false }));

// As when the network is away at the moment in which the page asks for it.
vi.mock("./LiveUpdates", () => {
  chunk.asked += 1;
  if (!chunk.there) {
    throw new Error("Failed to fetch dynamically imported module");
  }
  return { LiveUpdates: () => <p>The live updates</p> };
});

beforeAll(async () => {
  await i18n.loadNamespaces([
    "common",
    "components",
    ...allFeatures.map((feature) => feature.namespace),
  ]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the shell, when the chunk of the live updates does not arrive", () => {
  it("shows its page and nothing in place of them, and asks again until they are there", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderApp("/orders", { session: sessionFor("SUPPORT") });
    await waitFor(() => {
      expect(chunk.asked).toBe(1);
    });
    // Time for the shell to draw what it got.
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(
      screen.getByRole("navigation", { name: "Main navigation" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.queryByText("The live updates")).toBeNull();

    chunk.there = true;
    // Somebody is at the page: nothing is asked for while nobody is.
    window.dispatchEvent(new Event("pointermove"));
    await act(() => vi.advanceTimersByTimeAsync(ASK_AGAIN_MS));
    expect(await screen.findByText("The live updates")).toBeInTheDocument();
    expect(chunk.asked).toBe(2);
  });
});
