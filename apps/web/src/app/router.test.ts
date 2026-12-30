import type { RouteObject } from "react-router";
import { describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { buildRoutes } from "./router";
import type { CrumbHandle } from "./shell/Breadcrumbs";

/** What every page calls itself in the path of the top bar, as a key. */
function crumbsOf(routes: readonly RouteObject[]): string[] {
  return routes.flatMap(({ handle, children }) => {
    const { crumb } = (handle ?? {}) as CrumbHandle;
    return [...(crumb ? [crumb] : []), ...crumbsOf(children ?? [])];
  });
}

describe("the path in the top bar", () => {
  // A word that is not there is drawn as its key, and nothing else says so.
  it("has a word for every page", async () => {
    const crumbs = crumbsOf(buildRoutes());
    await i18n.loadNamespaces(crumbs.map((key) => key.split(":")[0] ?? ""));
    expect(crumbs).toContain("master-data:menu.customers");
    expect(crumbs).toContain("workflows:order.crumb");
    expect(crumbs.filter((key) => !i18n.exists(key))).toEqual([]);
  });
});
