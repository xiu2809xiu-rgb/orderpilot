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
 * a page brings a namespace the shell has not loaded. The hook asks for the
 * namespaces itself and draws again when they arrive, which is what a plain
 * `useTranslation()` (the `common` namespace only) never did.
 */
export function useCrumbLabels(
  crumbs: readonly string[],
): (string | undefined)[] {
  const { t, i18n } = useTranslation(crumbs.map(namespaceOf), {
    useSuspense: false,
  });
  return crumbs.map((crumb) =>
    i18n.hasLoadedNamespace(namespaceOf(crumb)) ? t(crumb) : undefined,
  );
}
