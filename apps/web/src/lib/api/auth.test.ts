import type { Role } from "@orderpilot/shared";
import { QueryObserver } from "@tanstack/react-query";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { toast, useToastStore } from "@/components/common/toast";
import { queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { errorBody, sessionFor } from "@/test/fixtures";
import { onTakenOver } from "./adopt-session";
import {
  bootstrapSession,
  demoLogin,
  login,
  logout,
  openAgain,
  resetBootstrap,
} from "./auth";
import { AnotherPersonError, ApiError, NetworkError } from "./errors";
import { apiClient } from "./instance";

// The server masks by role. These tests hold the other half: an answer the
// browser already keeps must not be drawn for the next person at the same tab.

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** A tiny API: the demo sign-in answers with that role's session, sign-out with ok. */
function stubAuth(options: { signOutFails?: boolean; refreshAs?: Role } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
        "http://localhost",
      );
      if (url.pathname.endsWith("/auth/demo-login")) {
        const { role } = JSON.parse(
          typeof init?.body === "string" ? init.body : "{}",
        ) as { role: Role };
        return Promise.resolve(json(200, { data: sessionFor(role) }));
      }
      if (url.pathname.endsWith("/auth/refresh")) {
        return Promise.resolve(
          json(200, { data: sessionFor(options.refreshAs ?? "FINANCE") }),
        );
      }
      if (url.pathname.endsWith("/auth/logout")) {
        return options.signOutFails
          ? Promise.reject(new TypeError("Failed to fetch"))
          : Promise.resolve(json(200, { data: { ok: true } }));
      }
      return Promise.resolve(
        json(404, {
          error: {
            code: "NOT_FOUND",
            message: "x",
            details: null,
            traceId: "trace-auth-test",
          },
        }),
      );
    }),
  );
}

/** Something on screen: a query with a watcher, as a mounted list has. Returns how often it was asked. */
function onScreen(key: string) {
  const asked = { times: 0 };
  const observer = new QueryObserver(queryClient, {
    queryKey: [key],
    queryFn: () => {
      asked.times += 1;
      return Promise.resolve(`answer ${String(asked.times)}`);
    },
  });
  const stop = observer.subscribe(() => undefined);
  return { asked, stop };
}

beforeEach(() => {
  queryClient.clear();
  apiClient.reset();
  useSessionStore.setState({ status: "booting", session: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  queryClient.clear();
  apiClient.reset();
  useSessionStore.setState({ status: "booting", session: null });
});

describe("signing out", () => {
  it("leaves none of the answers the browser kept for the person who signed out", async () => {
    stubAuth();
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    queryClient.setQueryData(["vendor", "V-0007"], {
      accountNo: "000000000007",
    });
    queryClient.setQueryData(["vendors"], [{ no: "V-0007" }]);

    await logout();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(useSessionStore.getState().status).toBe("anonymous");
  });

  it("takes the messages in the corner away, which may still offer an Undo", async () => {
    stubAuth();
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    toast.done("Payment confirmed", { undo: vi.fn() });
    await logout();
    expect(useToastStore.getState().items).toEqual([]);
  });

  it("leaves none even when the server could not be reached", async () => {
    stubAuth({ signOutFails: true });
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    apiClient.markSessionStarted();
    queryClient.setQueryData(["vendor", "V-0007"], {
      accountNo: "000000000007",
    });

    await expect(logout()).rejects.toThrow();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(useSessionStore.getState().status).toBe("anonymous");
    // So nothing tries to renew what is over.
    expect(apiClient.hasSession()).toBe(false);
  });
});

describe("signing in over a session that ended while its page was open", () => {
  it("asks again, as the new person, for what is on screen, and drops what was only kept", async () => {
    stubAuth();
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    const page = onScreen("on-screen");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(1);
    });
    queryClient.setQueryData(["only-kept"], "what Finance was given");
    useSessionStore.getState().setExpired();

    await demoLogin("WAREHOUSE");

    await vi.waitFor(() => {
      expect(page.asked.times).toBe(2);
    });
    expect(queryClient.getQueryData(["only-kept"])).toBeUndefined();
    expect(useSessionStore.getState().session?.user.role).toBe("WAREHOUSE");
    page.stop();
  });

  it("keeps the page for the same person signing in again", async () => {
    stubAuth();
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    const page = onScreen("on-screen");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(1);
    });
    queryClient.setQueryData(["only-kept"], "what Finance was given");
    useSessionStore.getState().setExpired();

    await demoLogin("FINANCE");
    // Long enough for a reset to have asked again, had there been one.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(page.asked.times).toBe(1);
    expect(queryClient.getQueryData(["only-kept"])).toBe(
      "what Finance was given",
    );
    expect(useSessionStore.getState().status).toBe("active");
    page.stop();
  });
});

describe("a sign-in while a session is open", () => {
  it("asks once again, as the new person, for what is on screen", async () => {
    stubAuth();
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    const page = onScreen("on-screen");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(1);
    });
    queryClient.setQueryData(["only-kept"], "what Finance was given");

    await demoLogin("WAREHOUSE");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Twice more would mean the role menu resets again on top of the sign-in.
    expect(page.asked.times).toBe(2);
    expect(queryClient.getQueryData(["only-kept"])).toBeUndefined();
    page.stop();
  });

  it("leaves nothing of the earlier person in the cache at the first notification that carries the new one", async () => {
    stubAuth();
    const finance = sessionFor("FINANCE");
    const warehouse = sessionFor("WAREHOUSE");
    useSessionStore.getState().setSession(finance);
    const page = onScreen("on-screen");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(1);
    });
    queryClient.setQueryData(["vendor", "V-0007"], {
      accountNo: "000000000007",
    });
    // What the cache held at each notification that carried the new person.
    const held: unknown[][] = [];
    const stop = useSessionStore.subscribe((state) => {
      if (state.session?.user.id === warehouse.user.id && held.length === 0) {
        held.push(
          queryClient
            .getQueryCache()
            .getAll()
            .map((query) => query.state.data),
        );
      }
    });

    await demoLogin("WAREHOUSE");

    expect(held).toHaveLength(1);
    expect(held[0]?.filter((data) => data !== undefined)).toEqual([]);
    stop();
    page.stop();
  });

  it("keeps the page for the same person arriving again, as a refresh or the me call does", async () => {
    stubAuth();
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    const page = onScreen("on-screen");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(1);
    });
    queryClient.setQueryData(["only-kept"], "what Finance was given");

    await demoLogin("FINANCE");
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(page.asked.times).toBe(1);
    expect(queryClient.getQueryData(["only-kept"])).toBe(
      "what Finance was given",
    );
    page.stop();
  });

  it("makes the tab theirs for the client as well, from its answer on", async () => {
    stubAuth();
    const finance = sessionFor("FINANCE");
    const warehouse = sessionFor("WAREHOUSE");
    useSessionStore.getState().setSession(finance);
    document.cookie = "op_csrf=finances";
    onTestFinished(() => {
      document.cookie = "op_csrf=; Max-Age=0";
    });
    apiClient.markSessionStarted(finance.user.id);
    vi.mocked(fetch).mockImplementationOnce(() => {
      // The answer brings its cookies with it.
      document.cookie = "op_csrf=warehouses";
      return Promise.resolve(json(200, { data: warehouse }));
    });
    await demoLogin("WAREHOUSE");
    // It knows these cookies, and has nothing to ask.
    await apiClient.catchUp();
    expect(fetch).toHaveBeenCalledOnce();

    // It knows whose they are, too: Finance comes back at another tab.
    document.cookie = "op_csrf=finances-again";
    vi.mocked(fetch).mockImplementationOnce(() =>
      Promise.resolve(json(200, { data: finance })),
    );
    await expect(
      apiClient.request({
        method: "POST",
        url: "/api/v1/orders/SO-0006/cancel",
        body: { reason: "Synthetic" },
      }),
    ).rejects.toBeInstanceOf(AnotherPersonError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["of a demo role", () => demoLogin("WAREHOUSE")],
    [
      "with a password",
      () => login({ email: "synthetic@example.test", password: "synthetic" }),
    ],
  ])(
    "%s is not taken for one at another tab when a request learns of it first",
    async (_how, signInNow) => {
      stubAuth();
      const finance = sessionFor("FINANCE");
      const warehouse = sessionFor("WAREHOUSE");
      useSessionStore.getState().setSession(finance);
      document.cookie = "op_csrf=finances";
      apiClient.markSessionStarted(finance.user.id);
      const elsewhere = vi.fn();
      const stop = onTakenOver(elsewhere);
      onTestFinished(() => {
        stop();
        document.cookie = "op_csrf=; Max-Age=0";
      });
      const answer = () => json(200, { data: warehouse });
      let answerTheSignIn: () => void = () => undefined;
      vi.mocked(fetch)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              answerTheSignIn = () => {
                resolve(answer());
              };
            }),
        )
        .mockImplementationOnce(() => Promise.resolve(answer()));

      const signIn = signInNow();
      // The browser has the new cookies before the page has read the answer.
      document.cookie = "op_csrf=warehouses";
      await apiClient.catchUp();
      expect(useSessionStore.getState().session?.user.role).toBe("WAREHOUSE");
      answerTheSignIn();
      await signIn;

      expect(elsewhere).not.toHaveBeenCalled();
    },
  );

  it("does not empty anything before the sign-in has been answered", async () => {
    stubAuth();
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    queryClient.setQueryData(["only-kept"], "what Finance was given");
    const fetchMock = vi.mocked(fetch);
    let seenAtRequest: unknown = "not asked";
    fetchMock.mockImplementationOnce(() => {
      seenAtRequest = queryClient.getQueryData(["only-kept"]);
      return Promise.resolve(json(200, { data: sessionFor("WAREHOUSE") }));
    });

    await demoLogin("WAREHOUSE");

    expect(seenAtRequest).toBe("what Finance was given");
  });
});

describe("opening the app while the server does not answer", () => {
  type Answer = () => Response | Promise<Response>;
  const noAnswer: Answer = () => Promise.reject(new TypeError("offline"));
  const status = () => useSessionStore.getState().status;

  /** What `me` answers, one after the other; the last one stays. Returns when each question came, in seconds. */
  function serve(...answers: Answer[]) {
    const from = Date.now();
    const times: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        const answer = answers[Math.min(times.length, answers.length - 1)];
        times.push((Date.now() - from) / 1000);
        return Promise.resolve(answer?.() ?? noAnswer());
      }),
    );
    return times;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    resetBootstrap();
    apiClient.markSessionStarted();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetBootstrap();
  });

  it("asks again after a second, two and four, and opens as soon as there is an answer", async () => {
    const times = serve(noAnswer, noAnswer, noAnswer, () =>
      json(200, { data: sessionFor("FINANCE") }),
    );
    void bootstrapSession();
    await vi.advanceTimersByTimeAsync(6_999);
    expect(status()).toBe("booting");
    await vi.advanceTimersByTimeAsync(1);
    expect(status()).toBe("active");
    expect(times).toEqual([0, 1, 3, 7]);
  });

  it("says so after the last try, with what went wrong, and signs nobody out", async () => {
    const times = serve(() =>
      json(500, errorBody("INTERNAL_ERROR", "trace-start")),
    );
    void bootstrapSession();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(times).toEqual([0, 1, 3, 7]);
    expect(status()).toBe("unreachable");
    expect(useSessionStore.getState().problem).toMatchObject({
      traceId: "trace-start",
    });
    // The next try finds a session to ask for.
    expect(apiClient.hasSession()).toBe(true);
  });

  it("holds nobody at the mark for a server that takes long to fail", async () => {
    const slow: Answer = () =>
      new Promise((_resolve, reject) => {
        setTimeout(() => {
          reject(new TypeError("timed out"));
        }, 9_500);
      });
    const times = serve(slow);
    void bootstrapSession();
    await vi.advanceTimersByTimeAsync(9_500);
    expect(times).toEqual([0]);
    expect(status()).toBe("unreachable");
    expect(useSessionStore.getState().problem).toBeInstanceOf(NetworkError);
  });

  it.each([
    [3, [0, 3], "active"],
    [30, [0], "unreachable"],
  ])(
    "asks no sooner than the server says: Retry-After %i",
    async (seconds, expected, end) => {
      const times = serve(
        () =>
          new Response(JSON.stringify(errorBody("RATE_LIMITED")), {
            status: 429,
            headers: { "Retry-After": String(seconds) },
          }),
        () => json(200, { data: sessionFor("FINANCE") }),
      );
      void bootstrapSession();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(times).toEqual(expected);
      expect(status()).toBe(end);
    },
  );

  it("knows the cookies it asked with, not those of somebody who signed in meanwhile", async () => {
    document.cookie = "op_csrf=finances";
    onTestFinished(() => {
      document.cookie = "op_csrf=; Max-Age=0";
    });
    const times = serve(
      () => {
        document.cookie = "op_csrf=warehouses";
        return json(200, { data: sessionFor("FINANCE") });
      },
      () => json(200, { data: sessionFor("WAREHOUSE") }),
    );
    await bootstrapSession();
    await apiClient.catchUp();
    expect(times).toHaveLength(2);
    expect(useSessionStore.getState().session?.user.role).toBe("WAREHOUSE");
  });

  it("goes to the sign-in at once when the server says that nobody is signed in", async () => {
    const times = serve(() => json(401, errorBody("SESSION_EXPIRED")));
    void bootstrapSession();
    await vi.advanceTimersByTimeAsync(60_000);
    // The question and one renewal. Neither is asked twice.
    expect(times).toEqual([0, 0]);
    expect(status()).toBe("anonymous");
    expect(apiClient.hasSession()).toBe(false);
  });

  it("says it cannot be reached when only the renewal gets no answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.endsWith("/auth/refresh")
          ? Promise.reject(new TypeError("offline"))
          : Promise.resolve(json(401, errorBody("SESSION_EXPIRED"))),
      ),
    );
    void bootstrapSession();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(status()).toBe("unreachable");
    expect(useSessionStore.getState().problem).toBeInstanceOf(NetworkError);
    expect(useSessionStore.getState().problem).not.toBeInstanceOf(ApiError);
  });

  it("leaves the app open that the renewal has opened, when the question after it gets no answer", async () => {
    let renewed = false;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (renewed) return Promise.reject(new TypeError("offline"));
        if (!url.endsWith("/auth/refresh")) {
          return Promise.resolve(json(401, errorBody("SESSION_EXPIRED")));
        }
        renewed = true;
        return Promise.resolve(json(200, { data: sessionFor("FINANCE") }));
      }),
    );
    void bootstrapSession();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(useSessionStore.getState()).toMatchObject({
      status: "active",
      session: { user: { role: "FINANCE" } },
    });
  });

  it("opens on another try, and the page that says so stays until then", async () => {
    serve(noAnswer);
    void bootstrapSession();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(status()).toBe("unreachable");

    serve(noAnswer, () => json(200, { data: sessionFor("FINANCE") }));
    void openAgain();
    await vi.advanceTimersByTimeAsync(999);
    expect(status()).toBe("unreachable");
    await vi.advanceTimersByTimeAsync(1);
    expect(status()).toBe("active");
    expect(useSessionStore.getState().problem).toBeNull();
  });
});

describe("a silent refresh of the session", () => {
  it("leaves nothing of the earlier person in the cache at the first notification that carries a different one", async () => {
    stubAuth({ refreshAs: "WAREHOUSE" });
    const warehouse = sessionFor("WAREHOUSE");
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    apiClient.markSessionStarted();
    const page = onScreen("on-screen");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(1);
    });
    queryClient.setQueryData(["vendor", "V-0007"], {
      accountNo: "000000000007",
    });
    const held: unknown[][] = [];
    const stop = useSessionStore.subscribe((state) => {
      if (state.session?.user.id === warehouse.user.id && held.length === 0) {
        held.push(
          queryClient
            .getQueryCache()
            .getAll()
            .map((query) => query.state.data),
        );
      }
    });

    await apiClient.refresh();

    expect(held).toHaveLength(1);
    expect(held[0]?.filter((data) => data !== undefined)).toEqual([]);
    expect(useSessionStore.getState().session?.user.role).toBe("WAREHOUSE");
    stop();
    page.stop();
  });

  it("empties nothing for the same person", async () => {
    stubAuth({ refreshAs: "FINANCE" });
    useSessionStore.getState().setSession(sessionFor("FINANCE"));
    apiClient.markSessionStarted();
    const page = onScreen("on-screen");
    await vi.waitFor(() => {
      expect(page.asked.times).toBe(1);
    });
    queryClient.setQueryData(["only-kept"], "what Finance was given");

    await apiClient.refresh();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(page.asked.times).toBe(1);
    expect(queryClient.getQueryData(["only-kept"])).toBe(
      "what Finance was given",
    );
    expect(useSessionStore.getState().status).toBe("active");
    page.stop();
  });
});
