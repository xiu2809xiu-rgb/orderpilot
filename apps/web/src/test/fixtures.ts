import {
  DEFAULT_ROLE_PERMISSIONS,
  DEMO_PERSONAS,
  ROLES,
  type AuthOptions,
  type ErrorCode,
  type Permission,
  type Role,
  type Session,
  ERROR_HTTP_STATUS,
  isNeverInADemoSession,
} from "@orderpilot/shared";
import { vi } from "vitest";
import { lineAnswer } from "./liveLine";

/** The session of a demo sign-in, which lists what the server lists for it. */
export function sessionFor(role: Role, expiresInMs = 15 * 60_000): Session {
  const index = ROLES.indexOf(role) + 1;
  return {
    user: {
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      displayName: DEMO_PERSONAS[role],
      email: `${role.toLowerCase().replaceAll("_", ".")}@example.test`,
      role,
    },
    permissions: DEFAULT_ROLE_PERMISSIONS[role].filter(
      (permission) => !isNeverInADemoSession(permission),
    ),
    expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
    demo: true,
  };
}

/** The session of a person who signed in with a password: all that the role holds. */
export function passwordSessionFor(role: Role): Session {
  return {
    ...sessionFor(role),
    permissions: [...DEFAULT_ROLE_PERMISSIONS[role]],
    demo: false,
  };
}

/**
 * A role whose permissions a system admin has changed. For a test about one
 * permission: next to `sessionFor` of the same role, nothing else differs.
 */
export function sessionWith(role: Role, ...given: Permission[]): Session {
  const session = sessionFor(role);
  return { ...session, permissions: [...session.permissions, ...given] };
}

/** The same, with permissions taken away. */
export function sessionWithout(role: Role, ...taken: Permission[]): Session {
  const session = sessionFor(role);
  return {
    ...session,
    permissions: session.permissions.filter((one) => !taken.includes(one)),
  };
}

export function optionsFixture(demoMode: boolean): AuthOptions {
  return {
    demoMode,
    demoRoles: demoMode
      ? ROLES.map((role) => ({ role, displayName: DEMO_PERSONAS[role] }))
      : [],
  };
}

export function errorBody(code: ErrorCode, traceId = "trace-test-1") {
  return {
    error: { code, message: "server message", details: null, traceId },
  };
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export interface MockApiState {
  demoMode: boolean;
  /** The session `/auth/me` and `/auth/refresh` answer with; null means 401. */
  session: Session | null;
  refreshWorks: boolean;
  password: string;
  /** Holds back `/auth/options`, to test what the form does while it waits. */
  optionsDelayMs: number;
  /** A test's own answer to a route, such as "GET /orders/SO-1". It is asked first. */
  answer: (route: string) => Response | undefined;
}

/** A fake API for the auth contract. Calls are recorded in `fetch.mock.calls`. */
export function mockApi(initial: Partial<MockApiState> = {}) {
  const state: MockApiState = {
    demoMode: true,
    session: null,
    refreshWorks: true,
    password: "correct-horse",
    optionsDelayMs: 0,
    answer: () => undefined,
    ...initial,
  };

  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      input instanceof Request ? input.url : input.toString(),
      "http://localhost",
    );
    const route = `${init?.method ?? "GET"} ${url.pathname.replace("/api/v1", "")}`;
    const body =
      typeof init?.body === "string"
        ? (JSON.parse(init.body) as unknown)
        : null;

    const own = state.answer(route);
    if (own) return Promise.resolve(own);
    switch (route) {
      case "GET /auth/options":
        return new Promise<Response>((resolve) => {
          setTimeout(() => {
            resolve(json(200, { data: optionsFixture(state.demoMode) }));
          }, state.optionsDelayMs);
        });
      case "GET /auth/me":
        return Promise.resolve(
          state.session
            ? json(200, { data: state.session })
            : json(
                ERROR_HTTP_STATUS.UNAUTHENTICATED,
                errorBody("UNAUTHENTICATED"),
              ),
        );
      case "POST /auth/demo-login": {
        const { role } = body as { role: Role };
        state.session = sessionFor(role);
        return Promise.resolve(json(200, { data: state.session }));
      }
      case "POST /auth/login": {
        const { password } = body as { password: string };
        if (password !== state.password) {
          return Promise.resolve(
            json(401, errorBody("INVALID_CREDENTIALS", "trace-bad-login")),
          );
        }
        state.session = sessionFor("SUPPORT");
        return Promise.resolve(json(200, { data: state.session }));
      }
      // The Settings account card asks for it; "off" keeps every older test as it was.
      case "GET /auth/two-step":
        return Promise.resolve(
          json(200, {
            data: {
              state: "off",
              hasPassword: true,
              demoSignInSkips: state.demoMode,
              demoAdminBlocked: false,
              enabledAt: null,
              recoveryCodesLeft: null,
              lastLockedAt: null,
              resetNotice: null,
            },
          }),
        );
      // The shell asks for the person's availability: Available, so no test sees a 404 here.
      case "GET /availability/mine":
        return Promise.resolve(
          json(200, {
            data: { value: "AVAILABLE", setAt: null, expiresAt: null },
          }),
        );
      case "GET /availability":
        return Promise.resolve(
          json(200, {
            data: (url.searchParams.get("ids") ?? "")
              .split(",")
              .filter((id) => id !== "")
              .map((userId) => ({ userId, value: "AVAILABLE", setAt: null })),
          }),
        );
      // The shell listens for changes: an open line that says nothing.
      case "GET /live":
        return Promise.resolve(lineAnswer());
      case "POST /auth/refresh":
        return Promise.resolve(
          state.refreshWorks && state.session
            ? json(200, { data: state.session })
            : json(401, errorBody("SESSION_EXPIRED")),
        );
      case "POST /auth/logout":
        state.session = null;
        return Promise.resolve(json(200, { data: { ok: true } }));
      // Settings reads these two when a page test opens the AI or System health section.
      case "GET /ai/status":
        return Promise.resolve(
          json(200, {
            data: {
              provider: "mock",
              kind: "mock",
              model: "mock-extractor",
              mock: true,
            },
          }),
        );
      case "GET /system/checks/status":
        return Promise.resolve(
          json(200, {
            data: [
              { name: "database", status: "up", durationMs: 3 },
              { name: "redis", status: "up", durationMs: 4 },
              { name: "storage", status: "up", durationMs: 9 },
            ],
          }),
        );
      default:
        return Promise.resolve(json(404, errorBody("NOT_FOUND")));
    }
  });

  return { state, fetch: fetchMock };
}
