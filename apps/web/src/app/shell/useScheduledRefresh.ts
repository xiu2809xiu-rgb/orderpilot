import { useEffect } from "react";
import { waitBeforeTrying } from "@/lib/api/errors";
import { apiClient } from "@/lib/api/instance";
import { isHere, onPresence } from "@/lib/presence";
import { useSessionStore } from "@/stores/session";

/** A renewal starts this long before the access token ends, so a page never trips on it. */
const AHEAD_MS = 60_000;

/** After a renewal that failed: a server that restarts is back well inside the minute that is left. */
const TRY_AGAIN_MS = 10_000;

/**
 * Renews the session a minute before the access token ends. A renewal the
 * server could not answer is tried again for as long as the token lives. After
 * that nothing here asks any more: the next request is told that the token has
 * ended, and renews it then. It is the same when nobody is at the tab at that
 * moment: an open page does not keep a sign-in alive by itself. When they are
 * back it first finds out whose page it is. A session the server has ended is
 * not renewed: its page stays under the sign-in dialog, until somebody signs in
 * there or at another tab.
 */
export function useScheduledRefresh(): void {
  const expiresAt = useSessionStore((state) =>
    state.status === "active" ? state.session?.expiresAt : undefined,
  );
  useEffect(() => {
    if (!expiresAt) return;
    const end = Date.parse(expiresAt);
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    async function renew() {
      const renewal = await apiClient.refresh();
      // A renewed session has a new end, which starts this again.
      if (stopped || renewal.outcome !== "failed") return;
      const wait = waitBeforeTrying(renewal.error, TRY_AGAIN_MS);
      if (Date.now() + wait < end) plan(wait);
    }
    function plan(wait: number) {
      timer = setTimeout(() => {
        if (isHere()) void renew();
      }, wait);
    }

    plan(Math.max(5_000, end - Date.now() - AHEAD_MS));
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [expiresAt]);

  // All tabs of a browser share one sign-in. While nobody was at this one,
  // somebody else may have signed in at another, and then the page is theirs.
  useEffect(
    () =>
      onPresence(() => {
        if (isHere()) void apiClient.catchUp();
      }),
    [],
  );
}
