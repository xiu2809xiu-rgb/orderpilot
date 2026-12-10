import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** The namespace of a crumb written `"namespace:key"`; a bare key is `common`. */
function namespaceOf(crumb: string): string {
  const colon = crumb.indexOf(":");
  return colon > 0 ? crumb.slice(0, colon) : "common";
}

/**
 * The words of route crumbs (`"namespace:key"`), each one `undefined` until
 * its namespace has loaded. Every namespace but `common` loads lazily, and a
 * translation asked for too early returns the bare key ("title"), so a caller
 * must show nothing for a crumb that has no label yet and never the key.
 *
 * It does not suspend: a suspended shell would blank the whole app each time
 * a page brings a namespace the shell has not loaded.
 *
 * The namespaces are loaded here, not through `useTranslation`'s own list:
 * that list is a memo's dependency array, and React compares only the
 * entries two lists share, so a trail that grows by a crumb would keep the
 * old list and never ask for the new namespace.
 */
export function useCrumbLabels(
  crumbs: readonly string[],
): (string | undefined)[] {
  const { t, i18n } = useTranslation(undefined, { useSuspense: false });
  const [, redraw] = useState(0);
  const wanted = [...new Set(crumbs.map(namespaceOf))].sort();
  // A string, so the effect runs when the set changes and not on each render.
  const key = wanted.join(",");

  useEffect(() => {
    if (key === "") return;
    let live = true;
    void i18n.loadNamespaces(key.split(",")).then(() => {
      if (live) redraw((count) => count + 1);
    });
    return () => {
      live = false;
    };
  }, [i18n, key]);

  return crumbs.map((crumb) =>
    i18n.hasLoadedNamespace(namespaceOf(crumb)) ? t(crumb) : undefined,
  );
}
