import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// useScrollerStop.test.tsx covers the rule. This is about the real shell: the
// attribute is written by the hook, so a render of the shell, which gives
// `tabIndex={-1}` in its JSX every time, must not put the old value back.
describe("the real shell's page scroller", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces([
      "common",
      "directions-spark",
      "directions-parts",
      ...allFeatures.map((feature) => feature.namespace),
    ]);
  });

  it("keeps the value the hook wrote when the shell renders again", async () => {
    const user = userEvent.setup();
    renderApp("/settings", { session: sessionFor("SUPPORT") });
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    const main = document.getElementById("main");
    if (!main) throw new Error("main is not on the page");
    expect(main).toHaveAttribute("tabindex", "-1");
    // Let the page's own changes finish, so none of them works it out again.
    await new Promise((resolve) => setTimeout(resolve, 100));
    // What the hook writes while the page scrolls and holds nothing to tab to.
    main.setAttribute("tabindex", "0");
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
