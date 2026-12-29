import { useEffect } from "react";
import { registerDirtyForm } from "@/lib/dirty-forms";
import { useSessionStore } from "@/stores/session";

/**
 * For a small form outside this kit, which keeps what is typed in its own
 * state: put it inside the form, and say when that holds something that was
 * not sent. The app then asks before it takes the text away, at sign-out, at a
 * change of role and before a page that has changed is drawn anew. The form
 * kit does all this by itself.
 */
export function UnsentText({ holds }: { holds: boolean }) {
  useEffect(() => {
    if (!holds) return;
    const viewer = () => useSessionStore.getState().session?.user.id;
    const typedBy = viewer();
    // Whoever just signed in has typed nothing here.
    return registerDirtyForm(() => viewer() === typedBy);
  }, [holds]);
  return null;
}
