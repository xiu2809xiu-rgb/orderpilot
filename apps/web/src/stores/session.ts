import type { Session } from "@orderpilot/shared";
import { create } from "zustand";

/**
 * booting: asking the API who we are. anonymous: nobody signed in.
 * active: signed in. expired: the session ended while a page was open, so the
 * page stays and a sign-in dialog sits over it. unreachable: the API did not
 * tell us who we are, so nobody is signed out and nothing can open yet.
 */
export type SessionStatus =
  "booting" | "anonymous" | "active" | "expired" | "unreachable";

interface SessionState {
  status: SessionStatus;
  session: Session | null;
  /** What went wrong while the status is "unreachable", and null otherwise. */
  problem: unknown;
  setSession: (session: Session) => void;
  setAnonymous: () => void;
  setExpired: () => void;
  setUnreachable: (problem: unknown) => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  status: "booting",
  session: null,
  problem: null,
  setSession: (session) => {
    set({ status: "active", session, problem: null });
  },
  setAnonymous: () => {
    set({ status: "anonymous", session: null, problem: null });
  },
  setExpired: () => {
    set((state) => {
      // Before a session was open there is nothing to keep on screen. Told
      // twice that it has ended, an open page stays under its dialog.
      const open = state.status === "active" || state.status === "expired";
      return {
        status: open ? "expired" : "anonymous",
        session: open ? state.session : null,
        problem: null,
      };
    });
  },
  setUnreachable: (problem) => {
    set({ status: "unreachable", session: null, problem });
  },
}));

export function hasPermission(
  session: Session | null,
  permission: string | undefined,
): boolean {
  if (permission === undefined) return session !== null;
  return session?.permissions.some((p) => p === permission) ?? false;
}
