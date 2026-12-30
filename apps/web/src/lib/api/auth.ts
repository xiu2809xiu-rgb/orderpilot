import {
  authRoutes,
  type AuthOptions,
  type LoginRequest,
  type Role,
  type Session,
} from "@orderpilot/shared";
import { toast } from "@/components/common/toast";
import { removeDraftsOf } from "@/lib/draft-keys";
import { queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { adoptSession, signInHere } from "./adopt-session";
import { endsSession, waitBeforeTrying } from "./errors";
import { apiClient } from "./instance";

export async function fetchAuthOptions(): Promise<AuthOptions> {
  return (await apiClient.call(authRoutes.options)).data;
}

/** Adopts a session the server has issued. The second step calls it once its code is right and its green hold is over. */
export function finishSignIn(session: Session): Session {
  apiClient.markSessionStarted(session.user.id);
  // The guard for a different person is in adoptSession, which a silent
  // refresh goes through as well.
  adoptSession(session);
  return session;
}

export function demoLogin(role: Role): Promise<Session> {
  return signInHere(async () =>
    finishSignIn((await apiClient.call(authRoutes.demoLogin, { role })).data),
  );
}

export function login(body: LoginRequest): Promise<Session> {
  return signInHere(async () =>
    finishSignIn((await apiClient.call(authRoutes.login, body)).data),
  );
}

/**
 * Nobody is signed in at this tab any more. The person is done, or their
 * account went when the demo started fresh, so their drafts go too. A session
 * that only ran out never comes through here, and its drafts stay.
 */
export async function forgetSession(): Promise<void> {
  const viewerId = useSessionStore.getState().session?.user.id;
  if (viewerId !== undefined) removeDraftsOf(viewerId);
  apiClient.markSessionEnded();
  useSessionStore.getState().setAnonymous();
  // The server masks by role, but an answer the browser already keeps is
  // drawn again without asking. So every kept answer goes with the session:
  // the next person to sign in at this tab starts with none. Requests still
  // on their way are stopped first, so none can land afterwards.
  toast.clear();
  await queryClient.cancelQueries();
  queryClient.clear();
}

export async function logout(): Promise<void> {
  try {
    await apiClient.call(authRoutes.logout);
  } finally {
    await forgetSession();
  }
}

/** Between the tries while the app opens: a restart of the server takes a few seconds. */
const OPENING_WAITS_MS = [1_000, 2_000, 4_000];

/** No new try starts later than this. A server that fails slowly should not hold a person at the mark for minutes. */
const OPENING_LIMIT_MS = 10_000;

/** Asks who is signed in, and asks again when the answer says nothing about it. */
async function whoIsSignedIn(): Promise<Session> {
  const started = Date.now();
  for (const usual of OPENING_WAITS_MS) {
    try {
      return await apiClient.me();
    } catch (error) {
      const wait = waitBeforeTrying(error, usual);
      const tooLate = Date.now() - started + wait > OPENING_LIMIT_MS;
      if (endsSession(error) || tooLate) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return apiClient.me();
}

let booting: Promise<void> | null = null;

/** Finds out whether a session is open. With no sign of one, it asks nothing. */
export function bootstrapSession(): Promise<void> {
  booting ??= (async () => {
    if (!apiClient.hasSession()) {
      useSessionStore.getState().setAnonymous();
      return;
    }
    try {
      adoptSession(await whoIsSignedIn());
    } catch (error) {
      if (!endsSession(error)) {
        // A renewal on the way may have said who is signed in. Then the app is
        // open already, and it stays.
        if (useSessionStore.getState().status !== "active") {
          useSessionStore.getState().setUnreachable(error);
        }
        return;
      }
      apiClient.markSessionEnded();
      useSessionStore.getState().setAnonymous();
    }
  })();
  return booting;
}

/** Try again, on the page that says OrderPilot cannot be reached. That page stays until there is an answer. */
export function openAgain(): Promise<void> {
  booting = null;
  return bootstrapSession();
}

/** For tests: forget that the app has booted. */
export function resetBootstrap(): void {
  booting = null;
}
