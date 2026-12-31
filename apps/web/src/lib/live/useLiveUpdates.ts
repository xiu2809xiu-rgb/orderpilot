import { LIVE_PATH } from "@orderpilot/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/instance";
import { useSessionStore } from "@/stores/session";
import { HeldChanges } from "./held-changes";
import { keepConnected } from "./live-connection";
import { LiveRefresher } from "./live-refresher";
import { watchPerson } from "./person-at-work";
import { RegularLook } from "./regular-look";

/**
 * Listens to the server for as long as a person is signed in, and brings the
 * open page up to date when a list it shows has changed (P-15, ADR 0111). While
 * it hears nothing it looks for changes by the clock. It returns the changes
 * that wait for the person, for the notice that tells of them. The shell uses
 * it once.
 */
export function useLiveUpdates(): HeldChanges {
  const client = useQueryClient();
  const [held] = useState(() => new HeldChanges(client));
  // Another person at this tab, and the same one after their session ended, start afresh.
  const personId = useSessionStore((state) =>
    state.status === "active" ? state.session?.user.id : undefined,
  );
  useEffect(() => {
    if (personId === undefined) return;
    const person = watchPerson();
    const refresher = new LiveRefresher(client, held, person.busy, () =>
      apiClient.catchUp(),
    );
    const byTheClock = new RegularLook(() => {
      refresher.look();
    });
    byTheClock.start();
    const disconnect = keepConnected({
      open: (signal) =>
        apiClient.stream(LIVE_PATH, { mediaType: "text/event-stream", signal }),
      onOpen: () => {
        byTheClock.stop();
        refresher.opened();
      },
      onClose: () => {
        byTheClock.start();
      },
      onChange: (lists) => {
        refresher.told(lists);
      },
    });
    return () => {
      disconnect();
      byTheClock.stop();
      refresher.stop();
      person.stop();
    };
  }, [client, held, personId]);
  return held;
}
