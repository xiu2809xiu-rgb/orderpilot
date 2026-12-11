import { render, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { Breadcrumbs } from "./Breadcrumbs";

// Each case names a namespace no other case in this file loads: the loaded
// namespaces are module state, and a second case would find it already there.
function openAt(path: string, crumb: string) {
  useSessionStore.getState().setSession(sessionFor("SUPPORT"));
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Breadcrumbs />,
        handle: { crumb: "common:nav.home" },
        children: [{ path, handle: { crumb }, element: null }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

function trailText(): string {
  const nav = screen.queryByRole("navigation", { name: "Breadcrumb" });
  return nav ? (within(nav).queryByRole("list")?.textContent ?? "") : "";
}

describe("the trail of the top bar before a page's text has loaded", () => {
  it("never shows the bare key of an Upload crumb, then names the page", async () => {
    expect(i18n.hasLoadedNamespace("directions-intake")).toBe(false);
    openAt("/upload", "directions-intake:title");
    expect(screen.queryByText("title")).toBeNull();
    expect(trailText()).not.toContain("title");

    await waitFor(() => {
      expect(trailText()).toBe("Upload and review");
    });
    expect(screen.getByText("Upload and review")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("does the same for the kit sheet", async () => {
    expect(i18n.hasLoadedNamespace("directions-kit")).toBe(false);
    openAt("/gallery/kit", "directions-kit:title");
    expect(screen.queryByText("title")).toBeNull();
    // Nothing is shown rather than a parent standing in for the page.
    expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).toBeNull();

    await waitFor(() => {
      expect(trailText()).toBe("Kit sheet");
    });
  });
});
