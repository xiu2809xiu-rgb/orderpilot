import type { Session } from "@orderpilot/shared";
import type { QueryClient } from "@tanstack/react-query";
import { forgetKeptLists } from "@/lib/keptLists";
import { hasPermission } from "@/stores/session";

// One order's page: /orders/<number>. "new" is the entry form, not an order.
const ORDER_PAGE = /^\/orders\/(?!new\/?$)[^/]+\/?$/;

/**
 * Where to go after signing in as another role. Someone who follows one order
 * from team to team stays on that order's page, as long as the new role may
 * open orders (the same test as the route guard, on the new session); every
 * other page goes Home, because the new role may not have it, or it may not
 * mean the same thing to them.
 */
export function landingAfterSwitch(pathname: string, session: Session): string {
  const staysOnOrder =
    ORDER_PAGE.test(pathname) && hasPermission(session, "orders.read");
  return staysOnOrder ? pathname : "/";
}

type StayListener = (pathname: string) => void;
const stayListeners = new Set<StayListener>();

/**
 * Says that a change of role has deliberately kept the page at `pathname`. The
 * strip of open records listens: a page the viewer did not leave is theirs to
 * keep as a tab (ADR 0032, decision 2, note of 20 Nov 2026), unlike a page that
 * was only on screen for a moment while the person was being replaced.
 */
export function announceStay(pathname: string): void {
  for (const listener of [...stayListeners]) listener(pathname);
}

/** Listens for `announceStay`. Returns the function that stops listening. */
export function onStay(listener: StayListener): () => void {
  stayListeners.add(listener);
  return () => {
    stayListeners.delete(listener);
  };
}

/**
 * After a sign-in as another role, what the page kept beside the live queries
 * goes too: the possible-match lists, which live for a minute, and what the
 * given client only holds. What is on screen is not touched here. The sign-in
 * answer empties and asks again before the store holds the new person (`adoptSession`
 * in `lib/api/adopt-session.ts`), the one place that can promise no render pairs the
 * new name with the old figures. It does only synchronous work now, and stays
 * promise-shaped so the callers that await it (the role menu, and Upload's
 * switch to Support in screens/upload) keep working unchanged.
 */
export function startAsNewRole(client: QueryClient): Promise<void> {
  forgetKeptLists();
  client.removeQueries({ type: "inactive" });
  return Promise.resolve();
}

/** What `landAs` needs of the page it is called from. */
export interface Landing {
  client: QueryClient;
  /** The address the tab shows now. */
  pathname: string;
  navigate: (to: string) => void | Promise<void>;
}

/** Takes the tab, which is the new person's now, to where they begin. */
export async function landAs(
  session: Session,
  { client, pathname, navigate }: Landing,
): Promise<void> {
  // The new session has emptied the query cache already; this drops what is kept beside it.
  await startAsNewRole(client);
  const landing = landingAfterSwitch(pathname, session);
  // Staying put needs no navigation: that reset already redraws the page.
  if (landing !== pathname) await navigate(landing);
  else announceStay(pathname);
}
