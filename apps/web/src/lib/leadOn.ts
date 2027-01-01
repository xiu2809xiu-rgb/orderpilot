import { redirect, replace } from "react-router";

/**
 * Sends the address that was asked for on to another one. The one that the
 * browser itself opened, typed or from a bookmark or a message, is in its
 * history already, so the new one takes its place: on top of it, Back would
 * come to the old address, which leads straight here again. A link of ours that
 * leads on is never in the history, and the page it was pressed on stays there.
 */
export function leadOn(request: Request, to: string): Response {
  const asked = new URL(request.url).pathname;
  return asked === window.location.pathname ? replace(to) : redirect(to);
}
