import { isDemoReset } from "@/lib/demo-reset";
import { useSessionStore } from "@/stores/session";
import { adoptRenewed } from "./adopt-session";
import { ApiClient } from "./client";

/** The app's one client. It tells the session store when a session changes. */
export const apiClient = new ApiClient({
  onSessionEnded: (refusal) => {
    useSessionStore.getState().setExpired(isDemoReset(refusal));
  },
  onSessionRefreshed: adoptRenewed,
});
