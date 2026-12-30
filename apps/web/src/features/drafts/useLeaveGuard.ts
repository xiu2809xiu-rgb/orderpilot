import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
} from "react";
import { useBlocker, type Location } from "react-router";
import { registerDirtyForm } from "@/lib/dirty-forms";
import { useSessionStore } from "@/stores/session";

/** The tab and the page of messages are in the address, so both take the editors away. */
export function leavesMessages(from: Location, to: Location): boolean {
  if (from.pathname !== to.pathname) return true;
  const before = new URLSearchParams(from.search);
  const after = new URLSearchParams(to.search);
  return ["tab", "mpage"].some((name) => before.get(name) !== after.get(name));
}

/**
 * One guard for every message being edited: a router holds one blocker at a
 * time. The form kit's own guard watches the path only, and here the tab is in
 * the query.
 */
export function useLeaveGuard() {
  const [{ dirty, viewerId }] = useState(() => ({
    dirty: new Set<string>(),
    viewerId: useSessionStore.getState().session?.user.id,
  }));
  const setDirty = useCallback(
    (id: string, on: boolean) => {
      if (on) dirty.add(id);
      else dirty.delete(id);
    },
    [dirty],
  );
  const held = useCallback(
    () =>
      dirty.size > 0 &&
      // Whoever just signed in has no unsaved changes here.
      useSessionStore.getState().session?.user.id === viewerId,
    [dirty, viewerId],
  );

  useEffect(() => registerDirtyForm(held), [held]);
  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (held()) event.preventDefault();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [held]);

  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        held() && leavesMessages(currentLocation, nextLocation),
      [held],
    ),
  );
  // Where the person was typing. A kept edit goes back there, never to the tab
  // that was pressed: a tab that takes focus selects itself and asks again.
  const field = useRef<HTMLElement | null>(null);
  const rememberField = useCallback((event: FocusEvent) => {
    const { target } = event;
    if (target.matches("form input, form textarea")) {
      field.current = target as HTMLElement;
    }
  }, []);
  const lastField = useCallback(
    () => (field.current?.isConnected ? field.current : null),
    [],
  );
  return { setDirty, blocker, rememberField, lastField };
}
