import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// holdsTabStop has its own tests, and a populated page such as Settings holds
// tab stops, so it is told to find none: this file is about the wiring. The
// real shell must call the hook, and the attribute the hook writes must
// survive a render of the shell, whose JSX gives `tabIndex={-1}` every time.
vi.mock("./holdsTabStop", () => ({ holdsTabStop: () => false }));

describe("the real shell's page scroller", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces([
      "common",
      "directions-spark",
      "directions-parts",
      ...allFeatures.map((feature) => feature.namespace),
    ]);
  });

  it("writes the stop through the hook, and keeps it when the shell renders again", async () => {
    const user = userEvent.setup();
    renderApp("/settings", { session: sessionFor("SUPPORT") });
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    const main = document.getElementById("main");
    if (!main) throw new Error("main is not on the page");
    // jsdom has no layout: main is made to scroll, then a change of its
    // children, as a page's content arriving is, makes the hook work it out.
    Object.defineProperty(main, "scrollHeight", {
      configurable: true,
      value: 2000,
    });
    Object.defineProperty(main, "clientHeight", {
      configurable: true,
      value: 500,
    });
    main.appendChild(document.createElement("div"));
    await waitFor(() => {
      expect(main).toHaveAttribute("tabindex", "0");
    });
    await user.click(
      screen.getByRole("button", { name: "Collapse the panel" }),
    );
    expect(
      screen
        .getByRole("navigation", { name: "Main navigation" })
        .closest("aside"),
    ).toHaveAttribute("data-collapsed", "true");
    expect(main).toHaveAttribute("tabindex", "0");
  });
});
