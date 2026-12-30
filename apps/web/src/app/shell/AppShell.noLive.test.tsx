import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

/** How often the shell has asked for the chunk of the live updates. */
const asked = vi.hoisted(() => ({ times: 0 }));

// As after a release: the page that is open asks for a chunk that is gone.
vi.mock("./LiveUpdates", () => {
  asked.times += 1;
  throw new Error("Failed to fetch dynamically imported module");
});

beforeAll(async () => {
  await i18n.loadNamespaces([
    "common",
    "components",
    ...allFeatures.map((feature) => feature.namespace),
  ]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the shell, when the chunk of the live updates does not arrive", () => {
  it("shows its page, and nothing in place of them", async () => {
    renderApp("/orders", { session: sessionFor("SUPPORT") });
    await waitFor(() => {
      expect(asked.times).toBe(1);
    });
    // Time for the shell to draw what it got.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.getByRole("navigation", { name: "Main navigation" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.queryByTestId("page-changed")).toBeNull();
  });
});
