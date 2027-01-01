import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { apiClient } from "@/lib/api/instance";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

function found(element: HTMLElement | null): HTMLElement {
  if (!element) throw new Error("The element is not on the page");
  return element;
}

// Settings is the lightest real page, so these tests are about the frame
// around it: the panel, the bar and what they open.
describe("the shell around every page", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces([
      "common",
      "settings",
      "directions-spark",
      "directions-parts",
      ...allFeatures.map((feature) => feature.namespace),
    ]);
  });

  async function open(role: Parameters<typeof sessionFor>[0] = "SUPPORT") {
    const view = renderApp("/settings", { session: sessionFor(role) });
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    return view;
  }

  it("renews the session by itself before it ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const refresh = vi
      .spyOn(apiClient, "refresh")
      .mockResolvedValue({ outcome: "renewed" });
    try {
      renderApp("/settings", { session: sessionFor("SUPPORT", 90_000) });
      await screen.findByRole("heading", { level: 1, name: "Settings" });
      expect(refresh).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      refresh.mockRestore();
      vi.useRealTimers();
    }
  });

  it("has the panel beside the page, with the open page marked", async () => {
    await open();
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(found(nav.closest("aside"))).toHaveAttribute(
      "data-collapsed",
      "false",
    );
    // Settings is the gear beside the account button, outside the menu.
    expect(
      within(nav).queryByRole("link", { name: "Settings" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("has the top bar: the trail, search, upload, Spark, the bell and the theme", async () => {
    await open();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByText("Settings")).toHaveAttribute(
      "aria-current",
      "page",
    );
    // A top-level page shows its own name alone: the panel is the way back.
    expect(within(crumbs).queryByRole("link")).toBeNull();
    const bar = found(crumbs.closest("header"));
    expect(
      within(bar).getByRole("button", { name: "Search or jump to" }),
    ).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");
    expect(within(bar).getByRole("link", { name: "Upload" })).toHaveAttribute(
      "href",
      "/upload",
    );
    expect(within(bar).getByRole("button", { name: "Spark" })).toBeVisible();
    expect(
      within(bar).getByRole("button", { name: /^Notifications/ }),
    ).toBeVisible();
    expect(
      within(bar).getByRole("switch", { name: "Light theme" }),
    ).toBeVisible();
  });

  it("listens for live updates once the page is there, on one line", async () => {
    const { fetch } = await open();
    const opened = () =>
      fetch.mock.calls.filter(
        ([url]) => typeof url === "string" && url.endsWith("/api/v1/live"),
      );
    await waitFor(() => {
      expect(opened()).toHaveLength(1);
    });
  });

  it("offers Upload only to a role that may upload documents", async () => {
    await open("FINANCE");
    expect(screen.queryByRole("link", { name: "Upload" })).toBeNull();
    // Spark is there for every role that holds spark.use, once, in the bar.
    expect(screen.getAllByRole("button", { name: "Spark" })).toHaveLength(1);
  });

  it("collapses the panel to a rail and opens it again", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(
      screen.getByRole("button", { name: "Collapse the panel" }),
    );
    const box = screen
      .getByRole("navigation", { name: "Main navigation" })
      .closest("aside");
    expect(box).toHaveAttribute("data-collapsed", "true");
    // The rail keeps every name for a screen reader.
    expect(screen.getByRole("link", { name: "Orders" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expand the panel" }));
    expect(box).toHaveAttribute("data-collapsed", "false");
  });

  it("opens the palette from the search field and goes where the panel goes", async () => {
    const user = userEvent.setup();
    const { router } = await open();
    await user.click(screen.getByRole("button", { name: "Search or jump to" }));
    const places = await screen.findByRole("group", { name: "Go to" });
    const names = within(places)
      .getAllByRole("option")
      .map((option) => option.textContent);
    // The same places as the panel: Orders once, and no order tracker, then
    // Settings and Help and words, which the gear and the palette reach.
    expect(names).toEqual([
      "Home",
      "My tasks",
      "Orders",
      "SPRs",
      "Documents",
      "Exceptions",
      "Customers",
      "Vendors",
      "Items",
      "Settings",
      "Help and words",
    ]);
    await user.click(within(places).getByRole("option", { name: "Customers" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/master-data/customers");
    });
  });

  it("opens Spark from its button and with Ctrl and a full stop, and closes it with Escape", async () => {
    const user = userEvent.setup();
    await open();
    // Spark is not mounted until it has been asked for.
    expect(screen.queryByRole("dialog", { name: "Spark" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Spark" }));
    expect(await screen.findByRole("dialog", { name: "Spark" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Spark" })).toBeNull();
    });
    // The shortcut opens it again, and the same key puts it away.
    await user.keyboard("{Control>}.{/Control}");
    expect(await screen.findByRole("dialog", { name: "Spark" })).toBeVisible();
    await user.keyboard("{Control>}.{/Control}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Spark" })).toBeNull();
    });
  });

  it("passes the accessibility check", async () => {
    const { container } = await open();
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);
});
