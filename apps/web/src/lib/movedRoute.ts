import type { Params, RouteObject } from "react-router";
import { leadOn } from "./leadOn";
import type { RecordHandle } from "./records";

/**
 * The route of an address that a page had before. Whoever opens it, from a link
 * of ours, a bookmark or a message, gets the page where it is now, with the
 * query. A Ctrl+click on such a link opens the tab that the page has now.
 */
export function movedRoute(
  path: string,
  movedTo: (params: Params) => string,
): RouteObject {
  return {
    path,
    handle: { movedTo } satisfies RecordHandle,
    loader: ({ params, request }) =>
      leadOn(request, `${movedTo(params)}${new URL(request.url).search}`),
  };
}
