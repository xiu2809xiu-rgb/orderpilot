import {
  createBrowserRouter,
  createMemoryRouter,
  type RouteObject,
} from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openRecord } from "@/components/common/openRecord";
import { storageKey, useRecordTabs } from "@/stores/recordTabs";
import { movedRoute } from "./movedRoute";
import { recordRoutes, setRecordRoutes } from "./recordRoutes";
import { currentAddress } from "./resolveRecord";

// A page of a record that moved from /old/things/T-1 to /things/T-1.

const routes: RouteObject[] = [
  {
    path: "/things",
    children: [
      { index: true, element: null },
      {
        path: ":no",
        handle: { record: { kind: "item", param: "no" } },
        element: null,
      },
    ],
  },
  {
    path: "/old",
    children: [
      { index: true, element: null },
      movedRoute("things/:no", ({ no = "" }) => `/things/${no}`),
    ],
  },
];

let before: RouteObject[];
beforeEach(() => {
  before = recordRoutes();
  setRecordRoutes(routes);
});
afterEach(() => {
  setRecordRoutes(before);
  useRecordTabs.setState({ owner: null, tabs: [] });
  localStorage.clear();
});

describe("an address that a page had before", () => {
  it("leads to the page where it is now, with its query", async () => {
    const router = createMemoryRouter(routes, { initialEntries: ["/old"] });
    await router.navigate("/old/things/T-1?tab=history");
    expect(router.state.location).toMatchObject({
      pathname: "/things/T-1",
      search: "?tab=history",
    });
    // One step in the history: Back leaves the page, and does not lead here again.
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe("/old");
  });

  it("gives up its place to the new one when the browser itself opened it", async () => {
    window.history.pushState(null, "", "/old");
    window.history.pushState(null, "", "/old/things/T-1?tab=history");
    const steps = window.history.length;
    const router = createBrowserRouter(routes);
    try {
      await vi.waitFor(() => {
        expect(router.state.location.pathname).toBe("/things/T-1");
      });
      expect(window.location.href).toMatch(/\/things\/T-1\?tab=history$/);
      expect(window.history.length).toBe(steps);
      // Back leads to the page before, and not to the old address, which would
      // lead straight here again.
      window.history.back();
      await vi.waitFor(() => {
        expect(router.state.location.pathname).toBe("/old");
      });
    } finally {
      router.dispose();
      window.history.replaceState(null, "", "/");
    }
  });

  it("is known as the new one before anybody goes there", () => {
    expect(currentAddress("/old/things/T-1?tab=history#top")).toBe(
      "/things/T-1?tab=history#top",
    );
    for (const same of ["/things/T-1?tab=history", "/old", "/nowhere"]) {
      expect(currentAddress(same)).toBe(same);
    }
  });

  it("opens the one tab of the page, in the background and in front", () => {
    const old = "/old/things/T-1";
    expect(openRecord(old, "background", "/things")).toBe("stay");
    expect(openRecord("/things/T-1", "plain", "/things")).toBe("go");
    expect(openRecord(old, "plain", "/things")).toBe("go");
    expect(useRecordTabs.getState().tabs).toEqual([
      expect.objectContaining({
        key: "/things/T-1",
        to: "/things/T-1",
        no: "T-1",
        listPath: "/things",
      }),
    ]);
  });

  it("is mended in a tab that was open before the page moved", () => {
    const tab = (no: string, listPath: string, query = "") => {
      const key = `${listPath}/${no}`;
      return { key, kind: "item", no, listPath, to: key + query, dirty: false };
    };
    localStorage.setItem(
      storageKey("viewer-1"),
      JSON.stringify([
        tab("T-1", "/old/things", "?tab=history"),
        tab("T-2", "/things"),
        // The same page again, opened after the move.
        tab("T-1", "/things"),
      ]),
    );
    useRecordTabs.getState().load("viewer-1");
    expect(useRecordTabs.getState().tabs).toEqual([
      tab("T-1", "/things", "?tab=history"),
      tab("T-2", "/things"),
    ]);
  });
});
