import type { Session } from "@orderpilot/shared";
import { toast } from "@/components/common/toast";
import { forgetShown, queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";

/**
 * Every session the tab is given passes here: a sign-in, the me call and a
 * silent refresh. When it hands the tab to another person, whether the earlier
 * session ended while its page was open or is still open (a change of role
 * from the menu), what that person was shown goes first. The store is given the
 * new person only afterwards, so no render can pair the new name with the
 * earlier figures. It waits for the answer, not before: emptying earlier would
 * let the page ask again as the earlier person. The same person arriving again
 * (a refresh, the me call) keeps the page.
 *
 * Its own file so the API client's instance and the sign-in calls can both
 * import it: it needs the query client and the store, and not the other way.
 * It answers whether the tab has gone to another person.
 */
export function adoptSession(session: Session): boolean {
  const before = useSessionStore.getState();
  const isAnother =
    before.session !== null && before.session.user.id !== session.user.id;
  if (isAnother) {
    forgetShown(queryClient);
    toast.clear();
  }
  before.setSession(session);
  return isAnother;
}

let signInsHere = 0;

/** Runs a sign-in of this tab's own, so that nobody takes it for one at another tab. */
export async function signInHere<T>(work: () => Promise<T>): Promise<T> {
  signInsHere += 1;
  try {
    return await work();
  } finally {
    signInsHere -= 1;
  }
}

type TakenOverListener = (session: Session) => void;
const listeners = new Set<TakenOverListener>();

/**
 * Tells when this tab has become another person's because they signed in at
 * another tab of the browser. Returns the way to stop listening.
 */
export function onTakenOver(listener: TakenOverListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Takes in the session that a renewal has brought. It is another person's only
 * when somebody has signed in elsewhere: at another tab, or here a moment ago.
 * A tab under its sign-in dialog comes back by it, whoever has signed in.
 */
export function adoptRenewed(session: Session): void {
  const wasOver = useSessionStore.getState().status === "expired";
  const isAnother = adoptSession(session);
  if (signInsHere > 0) return;
  if (isAnother) {
    for (const listener of [...listeners]) listener(session);
  } else if (wasOver) {
    // What the page asked for under the dialog was refused.
    void queryClient.invalidateQueries();
  }
}
