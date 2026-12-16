import { act, render, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { Breadcrumbs } from "./Breadcrumbs";

// The bar stays mounted while the visitor moves between pages, as it does in
// the app, so a page that adds a crumb must make the bar ask for its
// namespace. Each case names namespaces no other case loads (module state).
function openAtHome() {
  useSessionStore.getState().setSession(sessionFor("SUPPORT"));
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Breadcrumbs />,
        handle: { crumb: "common:nav.home" },
        children: [
          {
            path: "upload",
            handle: { crumb: "directions-intake:title" },
            element: null,
          },
          {
            path: "gallery",
            handle: { crumb: "common:nav.gallery" },
            element: null,
            children: [
              {
                path: "kit",
                handle: { crumb: "directions-kit:title" },
                element: null,
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function trailText(): string {
  const nav = screen.queryByRole("navigation", { name: "Breadcrumb" });
  return nav ? (within(nav).queryByRole("list")?.textContent ?? "") : "";
}

describe("the trail of the top bar after a move to a page with a new namespace", () => {
  it("names the Upload page when the bar was mounted at Home", async () => {
    const router = openAtHome();
    expect(i18n.hasLoadedNamespace("directions-intake")).toBe(false);

    await act(async () => {
      await router.navigate("/upload");
    });

    await waitFor(() => {
      expect(trailText()).toBe("Upload and review");
    });
    expect(screen.queryByText("title")).toBeNull();
  });

  it("names the kit sheet when the bar was mounted at the gallery", async () => {
    const router = openAtHome();
    expect(i18n.hasLoadedNamespace("directions-kit")).toBe(false);
    await act(async () => {
      await router.navigate("/gallery");
    });
    await act(async () => {
      await router.navigate("/gallery/kit");
    });

    await waitFor(() => {
      expect(trailText()).toContain("Kit sheet");
    });
    expect(screen.queryByText("title")).toBeNull();
  });
});
